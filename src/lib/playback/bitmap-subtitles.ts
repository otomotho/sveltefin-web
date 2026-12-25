/**
 * Rendu des sous-titres bitmap PGS via `libbitsub` (même paquet que
 * `jellyfin-web@6d967b1`, 1.13.0).
 *
 * L'import est dynamique : le chunk libbitsub (~1 Mio avec son wasm) n'est
 * téléchargé que lorsqu'une piste PGS est réellement affichée. Le serveur peut
 * alors livrer le sous-titre en `External` au lieu de l'incruster dans une
 * vidéo transcodée — c'est ce qui évite le transcodage 4K AV1 + PGS à 0,5× qui
 * provoque un buffering permanent sur un serveur sans décodage AV1 matériel.
 *
 * Un échec (module absent, wasm refusé, worker bloqué) ne lève jamais : la
 * piste est simplement signalée en erreur, la lecture continue.
 */
export interface LibbitsubRendererOptions {
	readonly video: HTMLVideoElement;
	readonly subUrl: string;
	readonly timeOffset: number;
	readonly streamingLoad: boolean;
	readonly rangeRequests: boolean;
	readonly prefetchWindow: { readonly before: number; readonly after: number };
	readonly displaySettings: { readonly aspectMode: 'stretch' | 'contain' | 'cover' };
	readonly onLoading?: () => void;
	readonly onLoaded?: () => void;
	readonly onError?: (error: Error) => void;
}

export type PgsAspectMode = 'stretch' | 'contain' | 'cover';

export interface LibbitsubRendererInstance {
	timeOffset?: number;
	updateCanvasSize?(): void;
	setDisplaySettings?(settings: { aspectMode?: PgsAspectMode }): void;
	dispose(): void;
}

export interface LibbitsubModule {
	readonly PgsRenderer: new (options: LibbitsubRendererOptions) => LibbitsubRendererInstance;
}

export type LibbitsubLoader = () => Promise<LibbitsubModule>;

export interface PgsRendererOptions {
	readonly video: HTMLVideoElement;
	readonly subUrl: string;
	readonly timeOffset?: number;
	readonly aspectMode?: PgsAspectMode;
	readonly onLoading?: () => void;
	readonly onLoaded?: () => void;
	readonly onError?: (error?: unknown) => void;
}

export interface PgsRendererHandle {
	setTimeOffset(value: number): void;
	setAspectMode(value: PgsAspectMode): void;
	dispose(): void;
}

export interface PgsRendererResult {
	readonly handle: PgsRendererHandle | null;
	readonly error?: unknown;
}

/** Import dynamique réel ; remplaçable en test par le second argument. */
export const loadLibbitsubModule: LibbitsubLoader = () =>
	import('libbitsub') as unknown as Promise<LibbitsubModule>;

export async function createPgsRenderer(
	options: PgsRendererOptions,
	load: LibbitsubLoader = loadLibbitsubModule
): Promise<PgsRendererResult> {
	try {
		const module = await load();
		const instance = new module.PgsRenderer({
			video: options.video,
			subUrl: options.subUrl,
			timeOffset: options.timeOffset ?? 0,
			streamingLoad: true,
			rangeRequests: true,
			prefetchWindow: { before: 1, after: 2 },
			displaySettings: { aspectMode: options.aspectMode ?? 'stretch' },
			...(options.onLoading ? { onLoading: options.onLoading } : {}),
			...(options.onLoaded ? { onLoaded: options.onLoaded } : {}),
			...(options.onError ? { onError: options.onError } : {})
		});

		let disposed = false;
		return {
			handle: {
				setTimeOffset(value: number) {
					if (disposed) return;
					instance.timeOffset = value;
				},
				setAspectMode(value: PgsAspectMode) {
					if (disposed) return;
					instance.setDisplaySettings?.({ aspectMode: value });
				},
				dispose() {
					if (disposed) return;
					disposed = true;
					try {
						instance.dispose();
					} catch {
						// La libération d'une instance déjà cassée ne doit pas remonter.
					}
				}
			}
		};
	} catch (error) {
		return { handle: null, error };
	}
}
