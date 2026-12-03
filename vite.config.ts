import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';

const PDFJS_ROOT = 'node_modules/pdfjs-dist';
/** Dossiers de données pdf.js copiés tels quels (chargés seulement si un PDF en a besoin). */
const PDFJS_DATA_DIRS = ['standard_fonts', 'wasm'] as const;

const LIBASS_ROOT = 'node_modules/@jellyfin/libass-wasm/dist/js';

interface StaticAsset {
	readonly source: string;
	/** Chemin final sous la racine du build, sans le préfixe `/web`. */
	readonly target: string;
}

type PdfjsAsset = StaticAsset;

function pdfjsAssets(): PdfjsAsset[] {
	const assets: PdfjsAsset[] = [
		{
			source: join(PDFJS_ROOT, 'build/pdf.worker.min.mjs'),
			// Servi en texte : le lecteur en fait un Blob module. Un fichier `.js`
			// dans le build serait crawlé comme un chunk de l'app et ses imports
			// internes (`./qcms_bg.js`) déclencheraient le contrôle drop-in.
			target: 'pdfjs/pdf.worker.min.mjs.txt'
		},
		// Obligation Apache-2.0 : la licence accompagne les fichiers distribués.
		{ source: join(PDFJS_ROOT, 'LICENSE'), target: 'pdfjs/LICENSE.pdfjs.txt' }
	];

	for (const directory of PDFJS_DATA_DIRS) {
		const sourceDirectory = join(PDFJS_ROOT, directory);
		for (const name of readdirSync(sourceDirectory)) {
			if (!statSync(join(sourceDirectory, name)).isFile()) continue;
			// Toutes les données sont servies en `.txt` (type MIME connu de
			// Jellyfin) et lues en octets par `PdfAssetFactory` : ni `.pfb`, ni
			// `.icc`, ni fichier sans extension ne passeraient le drop-in.
			assets.push({
				source: join(sourceDirectory, name),
				target: `pdfjs/${directory}/${name}.txt`
			});
		}
	}

	return assets;
}

function contentType(path: string): string {
	switch (extname(path)) {
		case '.mjs':
		case '.js':
			return 'text/javascript; charset=utf-8';
		case '.ttf':
			return 'font/ttf';
		case '.woff2':
			return 'font/woff2';
		case '.icc':
			return 'application/octet-stream';
		case '.wasm':
			return 'application/wasm';
		default:
			return 'application/octet-stream';
	}
}

/**
 * pdf.js a besoin de son worker et de ses données embarquées, servis tels
 * quels. Le plugin les copie dans `pdfjs/` au build et les sert en dev : aucune
 * de ces ressources n'est demandée avant l'ouverture d'un PDF (ADR-0007).
 */
function pdfjsStaticAssets(): Plugin {
	const assets = pdfjsAssets();

	return {
		name: 'sveltefin:pdfjs-assets',
		apply: 'build',
		buildStart() {
			for (const asset of assets) {
				this.emitFile({
					type: 'asset',
					fileName: asset.target,
					source: readFileSync(asset.source)
				});
			}
		}
	};
}

function pdfjsDevAssets(): Plugin {
	const assets = pdfjsAssets();

	return {
		name: 'sveltefin:pdfjs-dev-assets',
		apply: 'serve',
		configureServer(server) {
			const prefix = `${server.config.base}pdfjs/`;

			server.middlewares.use((request, response, next) => {
				const pathname = (request.url ?? '').split('?')[0] ?? '';
				if (!pathname.startsWith(prefix)) return next();

				const relative = decodeURIComponent(pathname.slice(prefix.length));
				const asset = assets.find((entry) => entry.target === `pdfjs/${relative}`);
				if (!asset) return next();

				response.setHeader('Content-Type', contentType(relative));
				response.setHeader('Cache-Control', 'no-cache');
				createReadStream(asset.source).pipe(response);
			});
		}
	};
}

/**
 * libass-wasm : le worker, son wasm et la police de repli doivent être servis
 * côte à côte (le worker résout le wasm relativement à son URL). Aucun de ces
 * fichiers n'est demandé avant la première piste ASS (ADR-0009).
 */
function libassAssets(): StaticAsset[] {
	return [
		{
			source: join(LIBASS_ROOT, 'subtitles-octopus-worker.js'),
			target: 'libass/subtitles-octopus-worker.js'
		},
		{
			source: join(LIBASS_ROOT, 'subtitles-octopus-worker-legacy.js'),
			target: 'libass/subtitles-octopus-worker-legacy.js'
		},
		{
			source: join(LIBASS_ROOT, 'subtitles-octopus-worker.wasm'),
			target: 'libass/subtitles-octopus-worker.wasm'
		},
		{
			// Le paquet ne publie que le wasm moderne ; le worker legacy le cherche
			// sous ce nom. On duplique le binaire pour éviter un 404 de repli.
			source: join(LIBASS_ROOT, 'subtitles-octopus-worker.wasm'),
			target: 'libass/subtitles-octopus-worker-legacy.wasm'
		},
		{
			source: join(LIBASS_ROOT, 'default.woff2'),
			target: 'libass/default.woff2'
		},
		{
			source: join(LIBASS_ROOT, 'COPYRIGHT'),
			target: 'libass/COPYRIGHT.txt'
		}
	];
}

function libassStaticAssets(): Plugin {
	const assets = libassAssets();

	return {
		name: 'sveltefin:libass-assets',
		apply: 'build',
		buildStart() {
			for (const asset of assets) {
				this.emitFile({
					type: 'asset',
					fileName: asset.target,
					source: readFileSync(asset.source)
				});
			}
		}
	};
}

function libassDevAssets(): Plugin {
	const assets = libassAssets();

	return {
		name: 'sveltefin:libass-dev-assets',
		apply: 'serve',
		configureServer(server) {
			const prefix = `${server.config.base}libass/`;

			server.middlewares.use((request, response, next) => {
				const pathname = (request.url ?? '').split('?')[0] ?? '';
				if (!pathname.startsWith(prefix)) return next();

				const relative = decodeURIComponent(pathname.slice(prefix.length));
				const asset = assets.find((entry) => entry.target === `libass/${relative}`);
				if (!asset) return next();

				response.setHeader('Content-Type', contentType(relative));
				response.setHeader('Cache-Control', 'no-cache');
				createReadStream(asset.source).pipe(response);
			});
		}
	};
}

export default defineConfig({
	plugins: [
		pdfjsStaticAssets(),
		pdfjsDevAssets(),
		libassStaticAssets(),
		libassDevAssets(),
		sveltekit({
			compilerOptions: {
				// Svelte 5 runes partout, y compris dans les futurs composants.
				runes: true
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: 'index.html'
			}),
			paths: {
				// Montage fixe du client dans le conteneur Jellyfin (ADR-0001).
				base: '/web',
				// Le build est déposé dans /web : aucun asset ne doit partir de la racine du domaine.
				relative: true
			}
		})
	]
});
