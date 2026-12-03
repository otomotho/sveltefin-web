/**
 * Wrapper de worker pour `@jellyfin/libass-wasm` quand le client est servi par
 * Jellyfin.
 *
 * Jellyfin ne sert pas toutes les extensions : `.wasm` (et, selon la version,
 * `.woff2`) tombe en 404 depuis `/web`. Le build livre donc le worker et le wasm
 * sous `.txt` (comme les assets pdf.js de l'ADR-0007). Ce wrapper, exécuté comme
 * worker classique :
 *
 * 1. télécharge le texte du worker et le binaire wasm en `.txt` ;
 * 2. fournit le wasm à Emscripten via `Module.wasmBinary` (aucun fetch de wasm
 *    relatif à l'URL du worker) ;
 * 3. `importScripts` le worker depuis un blob JavaScript.
 *
 * L'URL du wrapper est un blob : le worker lui-même reste identique, et rien de
 * binaire n'est demandé au serveur sous une extension qu'il refuserait.
 */

export function libassWorkerSource(workerSourceUrl: string, wasmUrl: string): string {
	const worker = JSON.stringify(workerSourceUrl);
	const wasm = JSON.stringify(wasmUrl);

	return `(async () => {
	const pending = [];
	const buffer = function (event) { pending.push(event); };
	self.addEventListener('message', buffer);
	try {
		const workerResponse = await fetch(${worker}, { credentials: 'same-origin' });
		if (!workerResponse.ok) throw new Error('libass worker ' + workerResponse.status);
		const wasmResponse = await fetch(${wasm}, { credentials: 'same-origin' });
		if (!wasmResponse.ok) throw new Error('libass wasm ' + wasmResponse.status);
		const wasmBinary = await wasmResponse.arrayBuffer();
		self.Module = {
			wasmBinary: wasmBinary,
			locateFile: function (path) {
				return path.slice(-5) === '.wasm' ? ${wasm} : path;
			}
		};
		const source = await workerResponse.text();
		const blob = new Blob([source], { type: 'text/javascript' });
		importScripts(URL.createObjectURL(blob));
		self.removeEventListener('message', buffer);
		for (const event of pending) {
			if (typeof self.onmessage === 'function') self.onmessage(event);
		}
	} catch (error) {
		setTimeout(function () {
			throw error;
		}, 0);
	}
})();`;
}

/**
 * Crée l'URL blob du wrapper. Rend `null` quand le runtime n'a pas
 * `Blob`/`URL.createObjectURL` (tests Node sans navigateur) : l'appelant se
 * rabat alors sur l'URL `.txt`, qui déclenchera le repli texte de libass.
 */
export function createLibassWorkerUrl(workerSourceUrl: string, wasmUrl: string): string | null {
	if (
		typeof Blob === 'undefined' ||
		typeof URL === 'undefined' ||
		typeof URL.createObjectURL !== 'function'
	) {
		return null;
	}

	return URL.createObjectURL(
		new Blob([libassWorkerSource(workerSourceUrl, wasmUrl)], { type: 'text/javascript' })
	);
}

/** Libère une URL blob créée par `createLibassWorkerUrl`, sans toucher aux URLs normales. */
export function releaseLibassWorkerUrl(url: string | null | undefined): void {
	if (!url || !url.startsWith('blob:')) return;
	if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
	URL.revokeObjectURL(url);
}
