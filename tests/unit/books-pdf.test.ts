import { describe, expect, it } from 'bun:test';

import { PdfAssetFactory, PdfBook, pdfJsRequested } from '../../src/lib/books/pdf.js';

interface RenderCall {
	readonly canvas: unknown;
	readonly viewport: { width: number; height: number };
}

function fakeModule(options: { numPages?: number; failure?: Error; deferred?: boolean } = {}) {
	const renderCalls: RenderCall[] = [];
	const documentCalls: Record<string, unknown>[] = [];
	let destroyed = 0;
	let cancelled = 0;

	const module = {
		GlobalWorkerOptions: {} as { workerPort?: Worker | null; workerSrc?: string },
		getDocument: (parameters: Record<string, unknown>) => {
			documentCalls.push(parameters);
			return {
				promise: options.failure ? Promise.reject(options.failure) : Promise.resolve(fakeDocument()),
				async destroy() {
					destroyed += 1;
				}
			};
		}
	};

	function fakeDocument() {
		return {
			numPages: options.numPages ?? 3,
			async getPage() {
				return {
					getViewport: ({ scale }: { scale: number }) => ({
						width: 600 * scale,
						height: 800 * scale
					}),
					render: (parameters: {
						canvas: HTMLCanvasElement;
						viewport: { width: number; height: number };
					}) => {
						renderCalls.push({ canvas: parameters.canvas, viewport: parameters.viewport });
						const deferred = options.deferred && renderCalls.length === 1;
						const promise = deferred ? new Promise<void>(() => undefined) : Promise.resolve();
						return { promise, cancel: () => (cancelled += 1) };
					}
				};
			}
		};
	}

	return {
		module,
		renderCalls,
		documentCalls,
		get destroyed() {
			return destroyed;
		},
		get cancelled() {
			return cancelled;
		}
	};
}

function fakeCanvas(): {
	width: number;
	height: number;
	style: { width: string; height: string };
	getContext: () => { fillStyle: string; fillRect: () => void };
} {
	return {
		width: 0,
		height: 0,
		style: { width: '', height: '' },
		getContext: () => ({ fillStyle: '', fillRect: () => undefined })
	};
}

describe('lecteur PDF — pdf.js chargé à la demande', () => {
	it('ne demande pdf.js qu’à l’ouverture d’un document', () => {
		expect(pdfJsRequested()).toBe(false);
	});

	it('ouvre un document via un chargeur injecté, sans toucher au module réel', async () => {
		const fake = fakeModule({ numPages: 3 });

		const book = await PdfBook.open(new Uint8Array([1, 2, 3]), { load: async () => fake.module });

		expect(book.pageCount).toBe(3);
		expect(pdfJsRequested()).toBe(false);
		expect(fake.documentCalls).toHaveLength(1);
		expect(fake.documentCalls[0]?.isEvalSupported).toBe(false);
		expect(fake.documentCalls[0]?.useSystemFonts).toBe(false);
		expect(fake.documentCalls[0]?.data).toBeInstanceOf(Uint8Array);
		expect(Array.from(fake.documentCalls[0]?.data as Uint8Array)).toEqual([1, 2, 3]);
	});

	it('branche le worker fourni au lieu de l’URL par défaut', async () => {
		const fake = fakeModule();
		const workerPort = { postMessage: () => undefined } as unknown as Worker;

		await PdfBook.open(new Uint8Array([1]), {
			load: async () => fake.module,
			workerPort
		});

		expect(fake.module.GlobalWorkerOptions.workerPort).toBe(workerPort);
	});

	it('rend la page à l’échelle demandée dans le canvas', async () => {
		const fake = fakeModule();
		const book = await PdfBook.open(new Uint8Array([1]), { load: async () => fake.module });
		const canvas = fakeCanvas();

		const size = await book.render(0, canvas as unknown as HTMLCanvasElement, {
			maxWidth: 300,
			maxHeight: 400,
			zoom: 2,
			devicePixelRatio: 2
		});

		// Page 600×800 : le facteur d'ajustement vaut 0,5, doublé par le zoom.
		expect(size).toEqual({ width: 600, height: 800 });
		expect(canvas.style.width).toBe('600px');
		expect(canvas.style.height).toBe('800px');
		expect(canvas.width).toBe(1200);
		expect(canvas.height).toBe(1600);
		expect(fake.renderCalls).toHaveLength(1);
	});

	it('annule le rendu en cours quand on tourne la page', async () => {
		const fake = fakeModule({ deferred: true });
		const book = await PdfBook.open(new Uint8Array([1]), { load: async () => fake.module });
		const canvas = fakeCanvas();
		const target = { maxWidth: 300, maxHeight: 400, zoom: 1, devicePixelRatio: 1 };

		void book.render(0, canvas as unknown as HTMLCanvasElement, target);
		await book.render(1, canvas as unknown as HTMLCanvasElement, target);

		expect(fake.cancelled).toBe(1);
		expect(fake.renderCalls).toHaveLength(2);
	});

	it('remonte l’erreur d’un PDF corrompu', async () => {
		const fake = fakeModule({ failure: new Error('InvalidPDFException') });

		try {
			await PdfBook.open(new Uint8Array([1]), { load: async () => fake.module });
			throw new Error('L’ouverture devait échouer.');
		} catch (error) {
			expect((error as Error).message).toContain('InvalidPDFException');
		}
	});

	it('libère le document à la fermeture', async () => {
		const fake = fakeModule();
		const book = await PdfBook.open(new Uint8Array([1]), { load: async () => fake.module });

		await book.destroy();
		expect(fake.destroyed).toBe(1);
	});
});

describe('assets pdf.js servis en .txt', () => {
	it('demande la police standard avec le suffixe .txt et rend les octets', async () => {
		const requested: string[] = [];
		const factory = new PdfAssetFactory(
			{
				standardFontDataUrl: '/web/pdfjs/standard_fonts/',
				wasmUrl: '/web/pdfjs/wasm/'
			},
			async (url) => {
				requested.push(url);
				return new Uint8Array([0xde, 0xad]);
			}
		);

		const bytes = await factory.fetch({
			kind: 'standardFontDataUrl',
			filename: 'LiberationSans-Regular.ttf'
		});

		expect(requested).toEqual([
			'/web/pdfjs/standard_fonts/LiberationSans-Regular.ttf.txt'
		]);
		expect(Array.from(bytes)).toEqual([0xde, 0xad]);
	});

	it('remonte l’erreur du lecteur d’asset quand le fichier manque', async () => {
		const factory = new PdfAssetFactory({ wasmUrl: '/web/pdfjs/wasm/' }, async (url) => {
			throw new Error(`Asset introuvable : ${url}`);
		});

		try {
			await factory.fetch({ kind: 'wasmUrl', filename: 'openjpeg.wasm' });
			throw new Error('Le chargement devait échouer.');
		} catch (error) {
			expect((error as Error).message).toContain('introuvable');
			expect((error as Error).message).toContain('openjpeg.wasm.txt');
		}
	});
});
