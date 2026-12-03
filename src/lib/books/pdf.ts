/**
 * Lecteur PDF — pdf.js chargé à la demande (ADR-0007).
 *
 * Ce module ne contient que l'adaptateur : `import('pdfjs-dist')` n'est résolu
 * qu'au premier `open()`, donc pdf.js et son worker restent hors du bundle
 * initial. Le document est rendu dans un `<canvas>` : le PDF n'est jamais mis
 * dans le DOM, aucun script embarqué (OpenAction JavaScript, Launch) ne peut
 * s'exécuter — pdf.js ne les prend pas en charge et `isEvalSupported` est
 * désactivé par précaution (avis GHSA-wgrm-67xf-hhpq).
 */

import { fetchAssetBytes } from '../api/asset.js';

export interface PdfPageViewport {
	readonly width: number;
	readonly height: number;
}

export interface PdfPageLike {
	getViewport(parameters: { scale: number }): PdfPageViewport;
	render(parameters: { canvas: HTMLCanvasElement; viewport: unknown }): {
		promise: Promise<void>;
		cancel(): void;
	};
	cleanup?(): void;
}

export interface PdfDocumentLike {
	readonly numPages: number;
	getPage(number: number): Promise<PdfPageLike>;
}

export interface PdfLoadingTaskLike {
	readonly promise: Promise<PdfDocumentLike>;
	/** pdf.js 6 : c'est la tâche, pas le document, qui libère le worker. */
	destroy(): Promise<void>;
}

export interface PdfModuleLike {
	readonly GlobalWorkerOptions: {
		workerPort?: Worker | null;
		workerSrc?: string;
	};
	getDocument(parameters: {
		data: Uint8Array;
		isEvalSupported?: boolean;
		useSystemFonts?: boolean;
		standardFontDataUrl?: string;
		wasmUrl?: string;
		iccUrl?: string;
		BinaryDataFactory?: PdfAssetFactoryConstructor;
	}): PdfLoadingTaskLike;
}

type PdfAssetKind = 'cMapUrl' | 'standardFontDataUrl' | 'wasmUrl';

export interface PdfAssetFactoryConstructor {
	new (parameters: {
		cMapUrl?: string | null;
		standardFontDataUrl?: string | null;
		wasmUrl?: string | null;
	}): { fetch(parameters: { kind: PdfAssetKind; filename: string }): Promise<Uint8Array> };
}

/**
 * pdf.js demande ses polices standard, ses fichiers wasm et ses profils ICC par
 * leur nom d'origine, alors que Jellyfin ne sert que les extensions qu'il
 * connaît (`.pfb`, `.icc` et les fichiers sans extension répondent 404). Nos
 * assets sont donc servis en `.txt` et cette factory, passée à `getDocument`,
 * lit les octets elle-même (jamais exécutés, jamais interprétés comme du JS).
 */
export class PdfAssetFactory {
	readonly #urls: Record<PdfAssetKind, string | null>;
	readonly #fetchBytes: (url: string) => Promise<Uint8Array>;

	constructor(
		parameters: {
			cMapUrl?: string | null;
			standardFontDataUrl?: string | null;
			wasmUrl?: string | null;
		},
		// pdf.js n'appelle le constructeur qu'avec les URLs ; les tests peuvent
		// injecter un lecteur sans réseau.
		fetchBytes: (url: string) => Promise<Uint8Array> = fetchAssetBytes
	) {
		this.#urls = {
			cMapUrl: parameters.cMapUrl ?? null,
			standardFontDataUrl: parameters.standardFontDataUrl ?? null,
			wasmUrl: parameters.wasmUrl ?? null
		};
		this.#fetchBytes = fetchBytes;
	}

	async fetch(parameters: { kind: PdfAssetKind; filename: string }): Promise<Uint8Array> {
		const base = this.#urls[parameters.kind];
		if (!base) throw new Error(`Asset pdf.js absent : ${parameters.kind}`);

		return this.#fetchBytes(`${base}${parameters.filename}.txt`);
	}
}

export interface PdfBookOptions {
	/** Injection pour les tests : évite d'importer le vrai module. */
	readonly load?: () => Promise<PdfModuleLike>;
	readonly workerPort?: Worker | null;
	/** Crée le worker du lecteur ; il est terminé avec le document. */
	readonly workerFactory?: () => Promise<Worker>;
	/** Base des données pdf.js (polices standard, wasm, ICC), servie par l'app. */
	readonly assetBaseUrl?: string;
}

export interface PdfRenderTarget {
	readonly maxWidth: number;
	readonly maxHeight: number;
	readonly zoom: number;
	readonly devicePixelRatio: number;
}

let requested = false;

/** Le module pdf.js n'est demandé qu'ici : rien ne l'importe au chargement. */
export async function loadPdfJs(): Promise<PdfModuleLike> {
	requested = true;
	return (await import('pdfjs-dist')) as unknown as PdfModuleLike;
}

/** Vrai dès qu'un appel à `loadPdfJs` a eu lieu (test de chunk lazy). */
export function pdfJsRequested(): boolean {
	return requested;
}

/** Base des assets pdf.js, servis par notre build (`/web/pdfjs/`). */
export function pdfAssetsBase(): string {
	const base = import.meta.env?.BASE_URL ?? '/web/';
	return `${base.replace(/\/?$/, '/')}pdfjs/`;
}

/** Worker module copié par le plugin Vite, jamais demandé au chargement de l'app. */
export async function createPdfWorker(): Promise<Worker> {
	const bytes = await fetchAssetBytes(`${pdfAssetsBase()}pdf.worker.min.mjs.txt`);
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'text/javascript' }));
	const worker = new Worker(url, { type: 'module' });

	// Le premier message du worker prouve que le Blob a été chargé.
	worker.addEventListener('message', () => URL.revokeObjectURL(url), { once: true });
	return worker;
}

function isCancelled(error: unknown): boolean {
	return error instanceof Error && /RenderingCancelled|AbortException/i.test(error.name + error.message);
}

export class PdfBook {
	readonly #document: PdfDocumentLike;
	readonly #task: PdfLoadingTaskLike;
	readonly #ownedWorker: Worker | null;
	#renderTask: { cancel(): void } | null = null;

	private constructor(
		document: PdfDocumentLike,
		task: PdfLoadingTaskLike,
		ownedWorker: Worker | null
	) {
		this.#document = document;
		this.#task = task;
		this.#ownedWorker = ownedWorker;
	}

	static async open(
		source: ArrayBuffer | Uint8Array,
		options: PdfBookOptions = {}
	): Promise<PdfBook> {
		const module = await (options.load ?? loadPdfJs)();

		const ownedWorker =
			!options.workerPort && options.workerFactory ? await options.workerFactory() : null;
		const workerPort = options.workerPort ?? ownedWorker;
		if (workerPort) {
			module.GlobalWorkerOptions.workerPort = workerPort;
		}

		const data = source instanceof Uint8Array ? source.slice() : new Uint8Array(source);
		const assetBase = options.assetBaseUrl;
		const task = module.getDocument({
			data,
			isEvalSupported: false,
			// Rendu déterministe : les polices base-14 viennent de nos assets, pas
			// des polices du système (et la factory `.txt` est réellement exercée).
			useSystemFonts: false,
			...(assetBase
				? {
						standardFontDataUrl: `${assetBase}standard_fonts/`,
						wasmUrl: `${assetBase}wasm/`,
						BinaryDataFactory: PdfAssetFactory
					}
				: {})
		});
		const document = await task.promise;

		return new PdfBook(document, task, ownedWorker);
	}

	get pageCount(): number {
		return this.#document.numPages;
	}

	/**
	 * Rend une page (index 0-based) ajustée au conteneur, puis multipliée par le
	 * zoom. Le canvas est suréchantillonné par `devicePixelRatio` pour rester net
	 * sur écran HiDPI ; sa taille CSS reste la taille logique.
	 */
	async render(
		index: number,
		canvas: HTMLCanvasElement,
		target: PdfRenderTarget
	): Promise<{ width: number; height: number }> {
		const page = await this.#document.getPage(index + 1);
		const base = page.getViewport({ scale: 1 });
		const fit = Math.min(
			target.maxWidth / base.width,
			target.maxHeight / base.height
		);
		const scale = Math.max(0.05, fit * target.zoom);
		const viewport = page.getViewport({ scale: scale * target.devicePixelRatio });

		const displayed = {
			width: Math.round(base.width * scale),
			height: Math.round(base.height * scale)
		};

		this.#renderTask?.cancel();
		canvas.width = Math.max(1, Math.round(viewport.width));
		canvas.height = Math.max(1, Math.round(viewport.height));
		canvas.style.width = `${displayed.width}px`;
		canvas.style.height = `${displayed.height}px`;

		const task = page.render({ canvas, viewport });
		this.#renderTask = task;

		try {
			await task.promise;
		} catch (error) {
			if (!isCancelled(error)) throw error;
		} finally {
			if (this.#renderTask === task) this.#renderTask = null;
			page.cleanup?.();
		}

		return displayed;
	}

	async destroy(): Promise<void> {
		this.#renderTask?.cancel();
		this.#renderTask = null;
		await this.#task.destroy();
		this.#ownedWorker?.terminate();
	}
}
