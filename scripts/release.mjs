#!/usr/bin/env node
/**
 * Construit l'archive de release à partir de `build/` :
 *
 *   sveltefin-web-<version>.tar.gz   contenu de build/ + LICENSE, NOTICE,
 *                                    NOTICE.dependencies.md, README.md, PARITY.md,
 *                                    CHANGELOG.md, version.json (dans build/), SBOM
 *   SHA256SUMS                       empreintes des fichiers publiés
 *
 * Prêt à monter : extrait dans un dossier, il devient `/web` (`index.html` à la
 * racine). L'archive ne contient ni node_modules ni sources.
 *
 * Reproductible : entrées triées, mtime figé (SOURCE_DATE_EPOCH ou date du commit),
 * propriétaire 0:0, uid/gid nuls, gzip sans horodatage.
 *
 * Usage :
 *   node scripts/release.mjs --version 13.0.0 \
 *     --sbom dist/sbom.cyclonedx.json \
 *     --notice dist/NOTICE.dependencies.md
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT, readVersion } from './version.mjs';

/** Documents obligatoires à la racine de l'archive (licence, notice, parité, journal). */
const REQUIRED_DOCS = ['LICENSE', 'NOTICE', 'README.md', 'PARITY.md', 'CHANGELOG.md'];

function option(args, name, fallback = null) {
	const index = args.indexOf(name);
	return index === -1 ? fallback : (args[index + 1] ?? fallback);
}

/** Liste récursive triée (ordre binaire) des fichiers d'un dossier. */
function walkFiles(root) {
	const files = [];
	const walk = (directory) => {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			if (entry.name === '.DS_Store' || entry.name.startsWith('._')) continue;
			const path = join(directory, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.isFile()) files.push(path);
		}
	};
	walk(root);
	return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function octal(buffer, offset, length, value) {
	buffer.write(value.toString(8).padStart(length - 1, '0'), offset, length - 1, 'ascii');
	buffer[offset + length - 1] = 0;
}

/** En-tête ustar d'un fichier (nom long réparti entre `name` et `prefix`). */
function tarHeader(name, size, mtime) {
	const header = Buffer.alloc(512, 0);
	let shortName = name;
	let prefix = '';
	if (Buffer.byteLength(name) > 100) {
		const split = name.lastIndexOf('/', 155);
		if (split === -1) throw new Error(`nom trop long pour ustar : ${name}`);
		prefix = name.slice(0, split);
		shortName = name.slice(split + 1);
		if (Buffer.byteLength(prefix) > 155 || Buffer.byteLength(shortName) > 100) {
			throw new Error(`nom trop long pour ustar : ${name}`);
		}
	}
	header.write(shortName, 0, 100, 'utf8');
	octal(header, 100, 8, 0o644); // mode
	octal(header, 108, 8, 0); // uid
	octal(header, 116, 8, 0); // gid
	octal(header, 124, 12, size);
	octal(header, 136, 12, mtime);
	header.write('        ', 148, 8, 'ascii'); // checksum calculé avec des espaces
	header.write('0', 156, 1, 'ascii'); // fichier régulier
	header.write('ustar\0', 257, 6, 'ascii');
	header.write('00', 263, 2, 'ascii');
	header.write(prefix, 345, 155, 'utf8');

	let checksum = 0;
	for (const byte of header) checksum += byte;
	header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
	return header;
}

/**
 * Construit un tar.gz déterministe depuis une liste de fichiers.
 * @param {Array<{ path: string, name: string }>} entries
 * @param {number} mtime
 * @returns {Buffer}
 */
export function createTarGz(entries, mtime) {
	const chunks = [];
	const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	for (const entry of sorted) {
		const content = readFileSync(entry.path);
		chunks.push(tarHeader(entry.name, content.length, mtime));
		chunks.push(content);
		const padding = (512 - (content.length % 512)) % 512;
		if (padding > 0) chunks.push(Buffer.alloc(padding, 0));
	}
	chunks.push(Buffer.alloc(1024, 0));
	return gzipSync(Buffer.concat(chunks), { level: 9 });
}

export function sha256(buffer) {
	return createHash('sha256').update(buffer).digest('hex');
}

/**
 * @param {{ version: string, buildDir: string, distDir: string, docs: Record<string,string>, sbom?: string | null, notice?: string | null, mtime: number }} options
 */
export function packageRelease({ version, buildDir, distDir, docs, sbom, notice, mtime }) {
	const indexPath = join(buildDir, 'index.html');
	if (!existsSync(indexPath)) throw new Error(`${indexPath} absent : lancer le build d'abord.`);

	const html = readFileSync(indexPath, 'utf8');
	if (!html.includes(`data-app-version="${version}"`)) {
		throw new Error(
			`build/index.html ne porte pas data-app-version="${version}" (stamp-version ?)`
		);
	}
	const buildVersion = JSON.parse(readFileSync(join(buildDir, 'version.json'), 'utf8'));
	if (buildVersion.version !== version) {
		throw new Error(`build/version.json annonce ${buildVersion.version}, attendu ${version}.`);
	}

	const stage = join(distDir, 'stage');
	rmSync(stage, { recursive: true, force: true });
	mkdirSync(stage, { recursive: true });

	const entries = [];
	for (const path of walkFiles(buildDir)) {
		const name = relative(buildDir, path).split(sep).join('/');
		const target = join(stage, name);
		mkdirSync(dirname(target), { recursive: true });
		copyFileSync(path, target);
		entries.push({ path: target, name });
	}

	for (const [name, source] of Object.entries(docs)) {
		if (!source || !existsSync(source)) throw new Error(`document manquant : ${name} (${source})`);
		const target = join(stage, name);
		copyFileSync(source, target);
		entries.push({ path: target, name });
	}

	const extras = [];
	if (sbom) {
		if (!existsSync(sbom)) throw new Error(`SBOM absent : ${sbom}`);
		copyFileSync(sbom, join(distDir, 'sbom.cyclonedx.json'));
		copyFileSync(sbom, join(stage, 'sbom.cyclonedx.json'));
		entries.push({ path: join(stage, 'sbom.cyclonedx.json'), name: 'sbom.cyclonedx.json' });
		extras.push(join(distDir, 'sbom.cyclonedx.json'));
	}
	if (notice) {
		if (!existsSync(notice)) throw new Error(`NOTICE des dépendances absent : ${notice}`);
		copyFileSync(notice, join(distDir, 'NOTICE.dependencies.md'));
		copyFileSync(notice, join(stage, 'NOTICE.dependencies.md'));
		entries.push({
			path: join(stage, 'NOTICE.dependencies.md'),
			name: 'NOTICE.dependencies.md'
		});
		extras.push(join(distDir, 'NOTICE.dependencies.md'));
	}

	const archive = join(distDir, `sveltefin-web-${version}.tar.gz`);
	const tarball = createTarGz(entries, mtime);
	writeFileSync(archive, tarball);
	rmSync(stage, { recursive: true, force: true });

	const assets = [archive, ...extras];
	const sums = assets
		.map(
			(asset) => `${sha256(readFileSync(asset))}  ${relative(distDir, asset).split(sep).join('/')}`
		)
		.sort()
		.join('\n');
	writeFileSync(join(distDir, 'SHA256SUMS'), `${sums}\n`);

	return {
		archive,
		version,
		files: entries.length,
		bytes: tarball.length,
		sha256: sha256(tarball),
		assets: assets.map((asset) => relative(distDir, asset).split(sep).join('/')),
		sums: `${sums}\n`
	};
}

/**
 * Prépare le contexte de l'image OCI depuis l'archive de release : `web/`
 * contient exactement ce que Ferrofin sert sous `/web`, licence et SBOM compris.
 * @param {{ archive: string, distDir: string }} options
 */
export function packageOciContext({ archive, distDir }) {
	if (!existsSync(archive)) throw new Error(`archive absente : ${archive}`);

	const contextDir = join(distDir, 'oci');
	const webDir = join(contextDir, 'web');
	rmSync(contextDir, { recursive: true, force: true });
	mkdirSync(webDir, { recursive: true });
	execFileSync('tar', ['-xzf', archive, '-C', webDir]);

	for (const required of ['index.html', 'version.json', 'LICENSE', 'NOTICE']) {
		if (!existsSync(join(webDir, required))) throw new Error(`${required} absent de l'image OCI`);
	}

	return { contextDir, webDir };
}

function isMain() {
	return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMain()) {
	const args = process.argv.slice(2);
	const info = readVersion();
	const version = option(args, '--version', info.version);
	if (version !== info.version) {
		throw new Error(`--version ${version} ≠ version.json ${info.version}`);
	}
	const distDir = resolve(option(args, '--dist', join(REPO_ROOT, 'dist')));
	const buildDir = resolve(option(args, '--build', join(REPO_ROOT, 'build')));
	mkdirSync(distDir, { recursive: true });

	const docs = {};
	for (const name of REQUIRED_DOCS) {
		docs[name] = join(REPO_ROOT, name);
	}

	const epoch = process.env.SOURCE_DATE_EPOCH;
	const mtime = epoch
		? Number(epoch)
		: Number(execFileSync('git', ['log', '-1', '--format=%ct'], { encoding: 'utf8' }).trim());

	const result = packageRelease({
		version,
		buildDir,
		distDir,
		docs,
		sbom: option(args, '--sbom'),
		notice: option(args, '--notice'),
		mtime
	});

	console.log(`release : ${result.archive}`);
	console.log(`  ${result.files} fichiers, ${result.bytes} octets`);
	console.log(`  sha256 ${result.sha256}`);
	console.log(`  assets : ${result.assets.join(', ')}`);

	if (args.includes('--oci')) {
		const context = packageOciContext({ archive: result.archive, distDir });
		console.log(`  contexte OCI : ${context.contextDir}`);
	}
}
