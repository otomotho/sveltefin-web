/**
 * `@jellyfin/libass-wasm` ne publie pas de typage. On déclare seulement
 * l'interface consommée par `src/lib/playback/ass.ts` (constructeur + dispose +
 * timeOffset), pas l'API interne de SubtitlesOctopus.
 */
declare module '@jellyfin/libass-wasm' {
	interface SubtitlesOctopusOptions {
		readonly video: HTMLVideoElement;
		readonly subContent?: string;
		readonly subUrl?: string;
		readonly availableFonts?: readonly string[];
		readonly workerUrl?: string;
		readonly legacyWorkerUrl?: string;
		readonly timeOffset?: number;
		readonly [key: string]: unknown;
	}

	export default class SubtitlesOctopus {
		timeOffset: number;
		constructor(options: SubtitlesOctopusOptions);
		dispose(): void;
		resize(width?: number, height?: number): void;
		setTrack(content: string): void;
		setTrackByUrl(url: string): void;
	}
}
