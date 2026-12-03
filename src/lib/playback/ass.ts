/**
 * Rendu ASS/SSA via `@jellyfin/libass-wasm` (même paquet et même version que
 * `jellyfin-web@6d967b1`, 4.2.4).
 *
 * L'import est dynamique : le chunk libass (~96 Kio de glue + worker + wasm)
 * n'est téléchargé que lorsqu'une piste ASS est réellement affichée. Les
 * options reproduisent `renderSsaAss` de `src/plugins/htmlVideoPlayer/plugin.js`
 * (memory/glyph limits, prescale, renderAhead, targetFps).
 *
 * Un échec (module absent, wasm refusé, worker bloqué) ne lève jamais : on rend
 * les cues ASS converties en texte (`fallbackCues`) pour que la lecture continue.
 */
import { parseAssCues, type SubtitleCue } from './subtitles.js';

export interface LibassOptions {
	readonly video: HTMLVideoElement;
	readonly subContent: string;
	readonly fonts?: readonly string[];
	readonly availableFonts?: readonly string[];
	readonly workerUrl: string;
	readonly legacyWorkerUrl?: string;
	readonly timeOffset: number;
	readonly renderMode: 'wasm-blend';
	readonly dropAllAnimations: boolean;
	readonly libassMemoryLimit: number;
	readonly libassGlyphLimit: number;
	readonly targetFps: number;
	readonly prescaleFactor: number;
	readonly prescaleHeightLimit: number;
	readonly maxRenderHeight: number;
	readonly resizeVariation: number;
	readonly renderAhead: number;
	readonly onError?: (error?: unknown) => void;
	readonly [key: string]: unknown;
}

export interface LibassInstance {
	timeOffset?: number;
	dispose(): void;
}

export interface LibassModule {
	readonly default: new (options: LibassOptions) => LibassInstance;
}

export type LibassLoader = () => Promise<LibassModule>;

export interface AssRendererOptions {
	readonly video: HTMLVideoElement;
	/** Contenu ASS/SSA exactement tel que téléchargé. */
	readonly content: string;
	/** URLs des polices embarquées (`MediaAttachments` + fallback serveur). */
	readonly fonts?: readonly string[];
	readonly workerUrl: string;
	readonly legacyWorkerUrl?: string;
	/** Police de repli servie avec le worker (`default.woff2`). */
	readonly fallbackFont?: string;
	readonly timeOffset?: number;
	readonly targetFps?: number;
	readonly onError?: (error?: unknown) => void;
}

export interface AssRendererHandle {
	setTimeOffset(value: number): void;
	dispose(): void;
}

export interface AssRendererResult {
	readonly handle: AssRendererHandle | null;
	readonly error?: unknown;
	/** Cues de repli, toujours disponibles même quand libass fonctionne. */
	readonly fallbackCues: readonly SubtitleCue[];
}

/** Import dynamique réel ; remplaçable en test par le second argument. */
export const loadLibassModule: LibassLoader = () =>
	import('@jellyfin/libass-wasm') as unknown as Promise<LibassModule>;

export async function createAssRenderer(
	options: AssRendererOptions,
	load: LibassLoader = loadLibassModule
): Promise<AssRendererResult> {
	const fallbackCues = parseAssCues(options.content);

	try {
		const module = await load();
		const instance = new module.default({
			video: options.video,
			subContent: options.content,
			fonts: [
				...(options.fonts ?? []),
				...(options.fallbackFont ? [options.fallbackFont] : [])
			],
			workerUrl: options.workerUrl,
			...(options.legacyWorkerUrl ? { legacyWorkerUrl: options.legacyWorkerUrl } : {}),
			...(options.fallbackFont ? { fallbackFont: options.fallbackFont } : {}),
			timeOffset: options.timeOffset ?? 0,
			renderMode: 'wasm-blend',
			dropAllAnimations: false,
			libassMemoryLimit: 40,
			libassGlyphLimit: 40,
			targetFps: options.targetFps ?? 24,
			prescaleFactor: 0.8,
			prescaleHeightLimit: 1080,
			maxRenderHeight: 2160,
			resizeVariation: 0.2,
			renderAhead: 90,
			...(options.onError ? { onError: options.onError } : {})
		});

		let disposed = false;
		return {
			handle: {
				setTimeOffset(value: number) {
					if (disposed) return;
					instance.timeOffset = value;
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
			},
			fallbackCues
		};
	} catch (error) {
		return { handle: null, error, fallbackCues };
	}
}
