import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';

import { rewriteLegacyWhere } from './scripts/legacy-css.mjs';
import { readVersion } from './scripts/version.mjs';

/**
 * Version de la release, lue depuis `version.json` (source unique) et injectée
 * en constante à la compilation. `scripts/stamp-version.mjs` la publie aussi
 * dans `build/version.json` et sur `<html data-app-version>`.
 */
const APP_VERSION = readVersion().version;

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
		case '.txt':
			return 'text/plain; charset=utf-8';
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
			target: 'libass/subtitles-octopus-worker.js.txt'
		},
		{
			source: join(LIBASS_ROOT, 'subtitles-octopus-worker.wasm'),
			target: 'libass/subtitles-octopus-worker.wasm.txt'
		},
		{
			source: join(LIBASS_ROOT, 'default.woff2'),
			target: 'libass/default.woff2.txt'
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

/**
 * Readiness du serveur de dev e2e, propre au worktree (#139).
 *
 * Les ports 4173/4174 sont partagés par tous les worktrees. La réponse porte
 * l'identité du checkout (même calcul que `playwright.config.ts`) : Playwright ne
 * réutilise un serveur que si c'est celui de ce worktree. Un autre checkout reçoit
 * 409, donc Playwright démarre le sien et `--strictPort` rend le conflit explicite.
 *
 * La readiness attend aussi la pré-transformation des modules de `src/` : sans
 * ça, les cinq workers compilent les mêmes routes à froid au premier écran et
 * peuvent dépasser les 5 s d'un `expect` (vécu sur `audio-session`).
 */
function e2eDevReadiness(): Plugin {
	const worktree = resolve(fileURLToPath(new URL('.', import.meta.url)));
	const identity = createHash('sha256').update(worktree).digest('hex').slice(0, 16);
	const sources = readdirSync(join(worktree, 'src'), { recursive: true, encoding: 'utf8' })
		.filter((entry) => !entry.endsWith('.d.ts'))
		.filter((entry) => entry.endsWith('.svelte') || entry.endsWith('.ts'))
		.map((entry) => `/src/${entry.split(sep).join('/')}`);

	return {
		name: 'sveltefin:e2e-dev-readiness',
		apply: 'serve',
		configureServer(server) {
			let warmup: Promise<void> | null = null;
			const warm = () => {
				warmup ??= Promise.allSettled(sources.map((url) => server.warmupRequest(url))).then(
					() => undefined
				);
				return warmup;
			};

			server.middlewares.use((request, response, next) => {
				const url = new URL(request.url ?? '/', 'http://e2e');
				if (url.pathname !== '/__e2e/dev-ready') return next();

				if (url.searchParams.get('worktree') !== identity) {
					response.statusCode = 409;
					response.end('another worktree');
					return;
				}

				void warm().then(() => {
					response.statusCode = 200;
					response.setHeader('Content-Type', 'text/plain; charset=utf-8');
					response.end('ready');
				});
			});
		}
	};
}

/**
 * Compatibilité CSS Chromium 87 (Jellyfin Media Player 1.12 / Qt WebEngine
 * 5.15) : Svelte 5 émet `:where(.svelte-xxxx)`, pseudo-classe inconnue avant
 * Chromium 88 → règle jetée. On la ramène à `.svelte-xxxx` dans les feuilles
 * finales (voir `scripts/legacy-css.mjs`).
 */
function legacyCssWhere(): Plugin {
	return {
		name: 'sveltefin:legacy-css-where',
		apply: 'build',
		enforce: 'post',
		generateBundle(_options, bundle) {
			for (const asset of Object.values(bundle)) {
				if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue;
				const source =
					typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
				const next = rewriteLegacyWhere(source);
				if (next !== source) asset.source = next;
			}
		}
	};
}

/**
 * libbitsub (PGS) charge son wasm via `new URL('../../pkg/libbitsub_bg.wasm',
 * import.meta.url)` et son glue via `new URL('../../pkg/libbitsub.js', ...)`.
 * Un `.wasm` ou un `.js` tiers dans `build/` ne passe pas la porte drop-in
 * (Jellyfin ne sert pas `.wasm` depuis `/web`, et le glue contient une chaîne
 * `./libbitsub_bg.js` qui ressemble à un asset de l'app). On inline donc le
 * wasm en data URL dans le chunk dynamique et on livre le glue en `.txt`, comme
 * libass (ADR-0009).
 */
const LIBBITSUB_ROOT = 'node_modules/libbitsub';
const LIBBITSUB_WASM = join(LIBBITSUB_ROOT, 'pkg/libbitsub_bg.wasm');
const LIBBITSUB_WASM_URL = "new URL('../../pkg/libbitsub_bg.wasm', import.meta.url).href";
const LIBBITSUB_GLUE_URL = "new URL('../../pkg/libbitsub.js', import.meta.url).href";
const LIBBITSUB_GLUE_IMPORT = "const mod = await import('../../pkg/libbitsub');";
const LIBBITSUB_GLUE_INIT = 'await mod.default();';
const LIBBITSUB_WORKER_IMPORT = 'const mod = await import(jsGlueUrl);';

function libbitsubAssets(): StaticAsset[] {
	return [
		{
			source: join(LIBBITSUB_ROOT, 'pkg/libbitsub.js'),
			target: 'libbitsub/libbitsub.js.txt'
		},
		{ source: join(LIBBITSUB_ROOT, 'LICENSE'), target: 'libbitsub/LICENSE.txt' }
	];
}

function libbitsubStaticAssets(): Plugin {
	const assets = libbitsubAssets();

	return {
		name: 'sveltefin:libbitsub-assets',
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

function libbitsubDevAssets(): Plugin {
	const assets = libbitsubAssets();

	return {
		name: 'sveltefin:libbitsub-dev-assets',
		apply: 'serve',
		configureServer(server) {
			const prefix = `${server.config.base}libbitsub/`;

			server.middlewares.use((request, response, next) => {
				const pathname = (request.url ?? '').split('?')[0] ?? '';
				if (!pathname.startsWith(prefix)) return next();

				const relative = decodeURIComponent(pathname.slice(prefix.length));
				const asset = assets.find((entry) => entry.target === `libbitsub/${relative}`);
				if (!asset) return next();

				response.setHeader('Content-Type', contentType(relative));
				response.setHeader('Cache-Control', 'no-cache');
				createReadStream(asset.source).pipe(response);
			});
		}
	};
}

function libbitsubInlineWasm(): Plugin {
	const dataUrl = `data:application/wasm;base64,${readFileSync(LIBBITSUB_WASM).toString('base64')}`;
	const glueUrl = "new URL('libbitsub/libbitsub.js.txt', document.baseURI).href";
	const glueImport = [
		`const __glueResponse = await fetch(${glueUrl});`,
		"if (!__glueResponse.ok) throw new Error('libbitsub glue ' + __glueResponse.status);",
		'const __glueBlob = new Blob([await __glueResponse.text()], { type: "application/javascript" });',
		'const __glueBlobUrl = URL.createObjectURL(__glueBlob);',
		'let mod;',
		'try { mod = await import(__glueBlobUrl); } finally { URL.revokeObjectURL(__glueBlobUrl); }'
	].join(' ');
	const workerImport = [
		'const __glueResponse = await fetch(jsGlueUrl);',
		"if (!__glueResponse.ok) throw new Error('libbitsub glue ' + __glueResponse.status);",
		'const __glueBlob = new Blob([await __glueResponse.text()], { type: "application/javascript" });',
		'const __glueBlobUrl = URL.createObjectURL(__glueBlob);',
		'let mod;',
		'try { mod = await import(__glueBlobUrl); } finally { URL.revokeObjectURL(__glueBlobUrl); }'
	].join(' ');

	return {
		name: 'sveltefin:libbitsub-inline-wasm',
		enforce: 'pre',
		transform(code, id) {
			const normalized = id.replaceAll('\\', '/');
			if (normalized.endsWith('/libbitsub/dist/ts/wasm.js')) {
				if (
					!code.includes(LIBBITSUB_WASM_URL) ||
					!code.includes(LIBBITSUB_GLUE_URL) ||
					!code.includes(LIBBITSUB_GLUE_IMPORT) ||
					!code.includes(LIBBITSUB_GLUE_INIT)
				) {
					return null;
				}
				return {
					code:
						`const __LIBBITSUB_WASM_URL = ${JSON.stringify(dataUrl)};\n` +
						code
							.replaceAll(LIBBITSUB_WASM_URL, '__LIBBITSUB_WASM_URL')
							.replace(LIBBITSUB_GLUE_URL, glueUrl)
							.replace(LIBBITSUB_GLUE_IMPORT, glueImport)
							.replace(
								LIBBITSUB_GLUE_INIT,
								'await mod.default({ module_or_path: __LIBBITSUB_WASM_URL });'
							),
					map: null
				};
			}
			if (normalized.endsWith('/libbitsub/dist/ts/worker.js')) {
				if (!code.includes(LIBBITSUB_WORKER_IMPORT)) return null;
				return { code: code.replace(LIBBITSUB_WORKER_IMPORT, workerImport), map: null };
			}
			return null;
		}
	};
}

export default defineConfig({
	define: {
		__SVELTEFIN_VERSION__: JSON.stringify(APP_VERSION)
	},
	build: {
		// Cible ES2019 pour les expressions (ADR-0014) : `?.` et `??` sont
		// downlevelés. La syntaxe de module produite par Vite (`import.meta`,
		// `import()`) exige ES2020, plancher que `bun run es:check` vérifie sur
		// chaque chunk. La `browserslist` de la référence descend jusqu'à
		// Chrome 27 (ES5), hors de portée d'esbuild/Svelte 5.
		target: 'es2019'
	},
	plugins: [
		pdfjsStaticAssets(),
		pdfjsDevAssets(),
		libassStaticAssets(),
		libassDevAssets(),
		libbitsubStaticAssets(),
		libbitsubDevAssets(),
		libbitsubInlineWasm(),
		e2eDevReadiness(),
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
		}),
		legacyCssWhere()
	]
});
