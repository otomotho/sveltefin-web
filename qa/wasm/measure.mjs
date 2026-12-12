#!/usr/bin/env node
/*
 * Mesures de l'ADR-0018 (player en WebAssembly) — issue 265.
 *
 * Usage :
 *   node qa/wasm/measure.mjs           # métadonnées npm + support navigateurs + budget
 *   node qa/wasm/measure.mjs --full    # ajoute le poids gzip réel de ffmpeg-core.wasm
 *                                      # (télécharge ~32 Mo, exige curl, tar, gzip)
 *
 * Pourquoi ce script : les chiffres de l'ADR doivent être re-vérifiables, pas
 * recopiés d'un commentaire. Aucune dépendance : `fetch` et `node:fs` suffisent.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const PACKAGES = [
	'@jellyfin/libass-wasm',
	'libav.js',
	'@ffmpeg/core',
	'@ffmpeg/core-mt',
	'mp4box'
];

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} Mo`;

async function npmSizes() {
	console.log('\nPaquets npm (taille décompressée, registre)');
	console.log('-'.repeat(62));
	for (const name of PACKAGES) {
		const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`);
		if (!response.ok) {
			console.log(`${name.padEnd(24)} introuvable (${response.status})`);
			continue;
		}
		const data = await response.json();
		console.log(`${name.padEnd(24)} ${data.version.padEnd(9)} ${mb(data.dist?.unpackedSize ?? 0)}`);
	}
}

async function webCodecs() {
	const response = await fetch(
		'https://raw.githubusercontent.com/Fyrd/caniuse/main/features-json/webcodecs.json'
	);
	if (!response.ok) {
		console.log('\nWebCodecs : données caniuse indisponibles');
		return;
	}
	const data = await response.json();
	const firstFull = (browser) =>
		Object.entries(data.stats[browser] ?? {})
			.filter(([, support]) => support === 'y')
			.map(([version]) => version)
			.sort((a, b) => parseFloat(a) - parseFloat(b))[0] ?? 'n/a';

	console.log('\nWebCodecs — première version pleinement supportée');
	console.log('-'.repeat(62));
	for (const browser of ['chrome', 'firefox', 'safari', 'ios_saf']) {
		console.log(`${browser.padEnd(10)} depuis ${firstFull(browser)}`);
	}
	console.log('Safari 16.4–18.7 : support vidéo seule (VideoDecoder), pas d’audio.');
}

function budget() {
	const budgets = JSON.parse(readFileSync('perf/budgets.json', 'utf8'));
	const video = budgets.routes?.video?.jsGzip;
	if (!video) return;
	console.log('\nBudget de la route vidéo (perf/budgets.json)');
	console.log('-'.repeat(62));
	console.log(`base ${Math.round(video.base / 1024)} KO gzip, budget ${Math.round(video.budget / 1024)} KO gzip`);
}

async function ffmpegWasm() {
	const response = await fetch('https://registry.npmjs.org/@ffmpeg/core/latest');
	const { dist } = await response.json();
	console.log(`\nTéléchargement de ${dist.tarball}`);
	const archive = execFileSync('curl', ['-sL', '--max-time', '180', dist.tarball], {
		maxBuffer: 1 << 30
	});
	const workdir = execFileSync('mktemp', ['-d'], { encoding: 'utf8' }).trim();
	const path = `${workdir}/core.tgz`;
	execFileSync('sh', ['-c', `cat > ${path} && tar xzf ${path} -C ${workdir}`], { input: archive });
	const wasm = execFileSync(
		'sh',
		['-c', `find ${workdir} -name 'ffmpeg-core.wasm' -size +1M | head -1`],
		{ encoding: 'utf8' }
	).trim();
	const raw = readFileSync(wasm);
	const gzipped = gzipSync(raw, { level: 9 });

	console.log('\nffmpeg-core.wasm');
	console.log('-'.repeat(62));
	console.log(`brut   ${mb(raw.length)}`);
	console.log(`gzip 9 ${mb(gzipped.length)}`);

	const budgets = JSON.parse(readFileSync('perf/budgets.json', 'utf8'));
	const video = budgets.routes?.video?.jsGzip;
	if (video) console.log(`soit ${(gzipped.length / video.budget).toFixed(1)}× le budget vidéo`);
}

await npmSizes();
await webCodecs();
budget();
if (process.argv.includes('--full')) await ffmpegWasm();
else console.log('\n(--full pour mesurer le poids gzip réel de ffmpeg-core.wasm)');
