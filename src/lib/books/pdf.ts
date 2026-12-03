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
		standardFontDataUrl?: string;
		wasmUrl?: string;
		iccUrl?: string;
	}): PdfLoadingTaskLike;
}

export interface PdfBookOptions {
	/** Injection pour les tests : évite d'importer le vrai module. */
	readonly load?: () => Promise<PdfModuleLike>;
	readonly workerPort?: Worker | null;
	/** Crée le worker du lecteur ; il est terminé avec le document. */
	readonly workerFactory?: () => Worker;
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
export function createPdfWorker(): Worker {
	return new Worker(`${pdfAssetsBase()}pdf.worker.min.mjs`, { type: 'module' });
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
			!options.workerPort && options.workerFactory ? options.workerFactory() : null;
		const workerPort = options.workerPort ?? ownedWorker;
		if (workerPort) {
			module.GlobalWorkerOptions.workerPort = workerPort;
		}

		const data = source instanceof Uint8Array ? source.slice() : new Uint8Array(source);
		const assetBase = options.assetBaseUrl;
		const task = module.getDocument({
			data,
			isEvalSupported: false,
			...(assetBase
				? {
						standardFontDataUrl: `${assetBase}standard_fonts/`,
						wasmUrl: `${assetBase}wasm/`,
						iccUrl: `${assetBase}iccs/`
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
