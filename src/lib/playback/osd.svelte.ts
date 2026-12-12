/**
 * État et commandes de l'OSD vidéo (#37).
 *
 * Le contrôleur ne rend rien : il relie un `<video>`/`<audio>` aux contrôles
 * (lecture, seek, volume, vitesse, plein écran, PiP) et tient l'état réactif
 * de l'OSD. `PlayerOsd.svelte` fournit les éléments et l'affichage.
 *
 * Comportement de référence (`jellyfin-web@6d967b1`,
 * `src/apps/legacy/controllers/playback/video/index.js`) :
 * - afficher au mouvement : `onPointerMove` (lignes 406-431), seuil 10 px ;
 * - masquer après 3 s : `startOsdHideTimer` (lignes 296-298) ;
 * - curseur masqué quand l'OSD l'est : `hideOsd` → `mouseManager.hideCursor()`
 *   (ligne 285) ;
 * - pas de minuterie quand un menu est ouvert : `resetIdle` (lignes 375-386) ;
 * - volume en courbe cubique : `htmlVideoPlayer/plugin.js:2203/2210`.
 */
import { OSD_HIDE_DELAY_MS, volumeToSlider } from './osd.js';

export type OsdMenu = 'audio' | 'subtitles' | 'rate' | 'quality' | 'settings' | null;

/**
 * Classe posée sur la scène quand l'API Fullscreen est indisponible ou refusée
 * (iOS, permission navigateur, iframe) : le lecteur occupe tout l'écran en CSS.
 * Elle est retirée en quittant le plein écran.
 */
export const PSEUDO_FULLSCREEN_CLASS = 'pseudo-fullscreen';

export interface OsdScheduler {
	set(callback: () => void, delayMs: number): unknown;
	clear(handle: unknown): void;
}

/** Ordonnanceur réel ; les tests injectent une horloge simulée. */
export const defaultOsdScheduler: OsdScheduler = {
	set(callback, delayMs) {
		return globalThis.setTimeout(callback, delayMs);
	},
	clear(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	}
};

export interface NativeFullscreenHandler {
	/** Bascule le plein écran géré par l'hôte (Jellyfin Media Player). */
	toggle(): void;
	/** État courant, quand l'hôte peut le relire. */
	isFullscreen?(): boolean;
}

export interface PlayerOsdOptions {
	/** Délai d'auto-masquage ; `OSD_HIDE_DELAY_MS` par défaut. */
	readonly hideDelayMs?: number;
	readonly scheduler?: OsdScheduler;
	/** Mémorise le volume natif (0-1) quand il change. */
	readonly onVolumeChange?: (volume: number) => void;
	/**
	 * Plein écran délégué à l'hôte (JMP) : la fenêtre native passe en plein
	 * écran, l'API Fullscreen du navigateur ne s'applique pas.
	 */
	readonly nativeFullscreen?: NativeFullscreenHandler;
}

function finiteOr(value: number, fallback: number): number {
	return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export class PlayerOsdController {
	readonly #scheduler: OsdScheduler;
	readonly #hideDelayMs: number;
	readonly #onVolumeChange: (volume: number) => void;
	readonly #nativeFullscreen: NativeFullscreenHandler | undefined;

	#media: HTMLMediaElement | null = null;
	#timer: unknown = null;
	#cleanup: (() => void) | null = null;
	/** Scène passée en plein écran CSS (repli quand l'API Fullscreen échoue). */
	#pseudoContainer: HTMLElement | null = null;
	#onPseudoKeydown = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		this.exitPseudoFullscreen();
	};

	/** Position et durée en secondes. */
	position = $state(0);
	duration = $state(0);
	/** Fin du tampon en secondes, `0` sans plage. */
	buffered = $state(0);
	paused = $state(true);
	volume = $state(1);
	muted = $state(false);
	rate = $state(1);
	ended = $state(false);

	/** OSD affiché ; le masquage laisse la place au lecteur nu. */
	visible = $state(true);
	menu = $state<OsdMenu>(null);
	fullscreen = $state(false);
	pipActive = $state(false);
	pipAvailable = $state(false);
	/** Vrai quand le focus clavier est dans l'OSD : l'auto-masquage s'arrête. */
	focusInside = $state(false);

	constructor(options: PlayerOsdOptions = {}) {
		this.#scheduler = options.scheduler ?? defaultOsdScheduler;
		this.#hideDelayMs = options.hideDelayMs ?? OSD_HIDE_DELAY_MS;
		this.#onVolumeChange = options.onVolumeChange ?? (() => undefined);
		this.#nativeFullscreen = options.nativeFullscreen;
	}

	get hideDelayMs(): number {
		return this.#hideDelayMs;
	}

	get media(): HTMLMediaElement | null {
		return this.#media;
	}

	/** Branche un média (et son conteneur plein écran) ; retourne le détachement. */
	attach(media: HTMLMediaElement | null): () => void {
		this.detach();
		this.#media = media;
		if (!media) return () => undefined;

		const sync = (): void => this.syncFromMedia();
		const onEnded = (): void => {
			this.ended = true;
			this.syncFromMedia();
		};
		const onVolume = (): void => {
			this.volume = finiteOr(media.volume, 1);
			this.muted = media.muted;
			this.#onVolumeChange(this.volume);
		};
		const onRate = (): void => {
			this.rate = finiteOr(media.playbackRate, 1) || 1;
		};
		const onFullscreen = (): void => {
			const target = typeof document === 'undefined' ? null : document.fullscreenElement;
			// Une entrée en plein écran natif remplace le repli CSS.
			if (target && this.#pseudoContainer) this.clearPseudoFullscreen();
			this.fullscreen = Boolean(target) || this.#pseudoContainer !== null;
		};
		const onEnterPip = (): void => {
			this.pipActive = true;
		};
		const onLeavePip = (): void => {
			this.pipActive = false;
		};

		media.addEventListener('timeupdate', sync);
		media.addEventListener('durationchange', sync);
		media.addEventListener('loadedmetadata', sync);
		media.addEventListener('seeking', sync);
		media.addEventListener('seeked', sync);
		media.addEventListener('progress', sync);
		media.addEventListener('play', sync);
		media.addEventListener('playing', sync);
		media.addEventListener('pause', sync);
		media.addEventListener('ended', onEnded);
		media.addEventListener('volumechange', onVolume);
		media.addEventListener('ratechange', onRate);
		media.addEventListener('enterpictureinpicture', onEnterPip);
		media.addEventListener('leavepictureinpicture', onLeavePip);

		if (typeof document !== 'undefined') {
			document.addEventListener('fullscreenchange', onFullscreen);
			this.fullscreen = Boolean(document.fullscreenElement) || this.#pseudoContainer !== null;
		}
		this.pipAvailable =
			!this.#nativeFullscreen &&
			typeof document !== 'undefined' &&
			Boolean(
				(document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled ??
					false
			);

		this.syncFromMedia();
		this.scheduleHide();

		const cleanup = (): void => {
			media.removeEventListener('timeupdate', sync);
			media.removeEventListener('durationchange', sync);
			media.removeEventListener('loadedmetadata', sync);
			media.removeEventListener('seeking', sync);
			media.removeEventListener('seeked', sync);
			media.removeEventListener('progress', sync);
			media.removeEventListener('play', sync);
			media.removeEventListener('playing', sync);
			media.removeEventListener('pause', sync);
			media.removeEventListener('ended', onEnded);
			media.removeEventListener('volumechange', onVolume);
			media.removeEventListener('ratechange', onRate);
			media.removeEventListener('enterpictureinpicture', onEnterPip);
			media.removeEventListener('leavepictureinpicture', onLeavePip);
			if (typeof document !== 'undefined') {
				document.removeEventListener('fullscreenchange', onFullscreen);
			}
		};
		this.#cleanup = cleanup;

		return () => {
			if (this.#cleanup === cleanup) this.#cleanup = null;
			cleanup();
		};
	}

	/** Relit l'état du média dans les champs réactifs. */
	syncFromMedia(): void {
		const media = this.#media;
		if (!media) return;

		const position = finiteOr(media.currentTime, 0);
		const duration = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
		const buffered = media.buffered;
		const bufferedEnd =
			buffered && buffered.length > 0 ? finiteOr(buffered.end(buffered.length - 1), 0) : 0;

		this.position = Math.min(position, duration > 0 ? duration : position);
		this.duration = duration;
		this.buffered = Math.min(bufferedEnd, duration > 0 ? duration : bufferedEnd);
		this.paused = media.paused;
		this.volume = finiteOr(media.volume, 1);
		this.muted = media.muted;
		this.rate = finiteOr(media.playbackRate, 1) || 1;
	}

	show(): void {
		this.visible = true;
		this.scheduleHide();
	}

	hide(): void {
		this.visible = false;
		this.menu = null;
		this.cancelHide();
	}

	toggle(): void {
		if (this.visible) this.hide();
		else this.show();
	}

	/** (Re)lance le masquage automatique si l'OSD est affiché et sans menu/focus. */
	scheduleHide(): void {
		this.cancelHide();
		if (!this.visible || this.menu !== null || this.focusInside) return;

		this.#timer = this.#scheduler.set(() => {
			this.#timer = null;
			if (this.menu !== null || this.focusInside) return;
			this.visible = false;
		}, this.#hideDelayMs);
	}

	cancelHide(): void {
		if (this.#timer != null) {
			this.#scheduler.clear(this.#timer);
			this.#timer = null;
		}
	}

	/** Un menu ouvert bloque le masquage ; sa fermeture relance la minuterie. */
	setMenu(menu: OsdMenu): void {
		this.menu = menu;
		if (menu !== null) this.cancelHide();
		else this.scheduleHide();
	}

	toggleMenu(menu: Exclude<OsdMenu, null>): void {
		this.setMenu(this.menu === menu ? null : menu);
	}

	closeMenu(): boolean {
		if (this.menu === null) return false;
		this.setMenu(null);
		return true;
	}

	/** Le focus clavier dans l'OSD gèle la minuterie (accessibilité). */
	setFocusInside(inside: boolean): void {
		this.focusInside = inside;
		if (inside) this.cancelHide();
		else this.scheduleHide();
	}

	togglePlay(): void {
		const media = this.#media;
		if (!media) return;

		if (media.paused) {
			const playing = media.play();
			if (playing && typeof playing.catch === 'function') void playing.catch(() => undefined);
		} else {
			media.pause();
		}
	}

	seekTo(seconds: number): void {
		const media = this.#media;
		if (!media) return;

		const duration = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
		let target: number;

		if (duration > 0) {
			target = Math.max(0, Math.min(seconds, duration));
		} else {
			// Direct : la durée est infinie. Le navigateur ne peut pas aller
			// au-delà de la fenêtre seekable (buffer serveur) ; on borne donc
			// explicitement au lieu de laisser un seek hors buffer échouer.
			target = seconds;
			const seekable = media.seekable;
			if (seekable && seekable.length > 0) {
				const liveStart = finiteOr(seekable.start(0), 0);
				const liveEnd = finiteOr(seekable.end(seekable.length - 1), target);
				target = Math.max(liveStart, Math.min(target, liveEnd));
			}
		}

		media.currentTime = target;
		this.position = target;
	}

	seekBy(seconds: number): void {
		const media = this.#media;
		if (!media) return;
		this.seekTo((media.currentTime || 0) + seconds);
	}

	seekPercent(percent: number, wasPlaying?: boolean): void {
		if (this.duration <= 0) return;
		const wasPaused = wasPlaying === undefined ? this.paused : !wasPlaying;
		this.seekTo((Math.min(100, Math.max(0, percent)) / 100) * this.duration);
		if (wasPaused) this.#media?.pause();
	}

	setVolumePercent(percent: number): void {
		const media = this.#media;
		if (!media) return;
		media.volume = (Math.min(100, Math.max(0, percent)) / 100) ** 3;
		this.volume = media.volume;
		this.#onVolumeChange(media.volume);
	}

	stepVolume(deltaPercent: number): void {
		const media = this.#media;
		if (!media) return;
		const current = volumeToSlider(media.volume);
		this.setVolumePercent(current + deltaPercent);
	}

	toggleMute(): void {
		const media = this.#media;
		if (!media) return;
		media.muted = !media.muted;
		this.muted = media.muted;
	}

	setRate(rate: number): void {
		const media = this.#media;
		if (!media) return;
		media.playbackRate = rate;
		this.rate = rate;
	}

	async togglePip(): Promise<void> {
		const media = this.#media as (HTMLMediaElement & {
			requestPictureInPicture?: () => Promise<unknown>;
		}) | null;
		if (!media) return;

		const pipDocument = document as Document & {
			pictureInPictureElement?: Element | null;
			exitPictureInPicture?: () => Promise<void>;
		};

		try {
			if (pipDocument.pictureInPictureElement) {
				await pipDocument.exitPictureInPicture?.();
				return;
			}
			await media.requestPictureInPicture?.();
		} catch {
			// PiP refusé (politique, piste non prête) : l'état reste inchangé.
			this.pipActive = false;
		}
	}

	async toggleFullscreen(container?: HTMLElement | null): Promise<void> {
		if (typeof document === 'undefined') return;

		// Hôte natif (JMP) : c'est la fenêtre qui passe en plein écran.
		if (this.#nativeFullscreen) {
			this.#nativeFullscreen.toggle();
			// La fenêtre native ne publie pas d'événement DOM : on suit le clic.
			this.fullscreen = !this.fullscreen;
			return;
		}

		const fullscreenDocument = document as Document & {
			exitFullscreen?: () => Promise<void>;
		};

		if (document.fullscreenElement) {
			try {
				await fullscreenDocument.exitFullscreen?.();
			} catch {
				// Refus de sortie : l'état reste celui du navigateur.
			}
			return;
		}

		if (this.#pseudoContainer) {
			this.exitPseudoFullscreen();
			return;
		}

		const target = (container ?? this.#media?.parentElement ?? this.#media) as
			| (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void })
			| null;

		// L'API standard d'abord, puis la variante WebKit (Safari/iPadOS), puis
		// le plein écran natif de la balise vidéo (iPhone, où seul le média peut
		// passer en plein écran), enfin le repli CSS : sur ces navigateurs, un
		// `requestFullscreen` absent laissait le bouton sans effet.
		try {
			if (target && typeof target.requestFullscreen === 'function') {
				await target.requestFullscreen();
				return;
			}
			if (target && typeof target.webkitRequestFullscreen === 'function') {
				await target.webkitRequestFullscreen();
				return;
			}
			const video = this.#media as
				| (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
				| null;
			if (video && typeof video.webkitEnterFullscreen === 'function') {
				video.webkitEnterFullscreen();
				return;
			}
		} catch {
			// Permission refusée (iframe, réglage navigateur) : repli CSS.
		}

		this.enterPseudoFullscreen(target);
	}

	/** Plein écran CSS : la scène couvre la fenêtre sans l'API Fullscreen. */
	enterPseudoFullscreen(container: HTMLElement | null): void {
		if (!container || typeof document === 'undefined') return;

		this.clearPseudoFullscreen();
		this.#pseudoContainer = container;
		container.classList.add(PSEUDO_FULLSCREEN_CLASS);
		this.fullscreen = true;
		window.addEventListener('keydown', this.#onPseudoKeydown);
	}

	/** Sort du plein écran CSS (le bouton et Échap l'utilisent). */
	exitPseudoFullscreen(): void {
		if (!this.#pseudoContainer) return;

		this.clearPseudoFullscreen();
		this.fullscreen = Boolean(document.fullscreenElement);
	}

	clearPseudoFullscreen(): void {
		this.#pseudoContainer?.classList.remove(PSEUDO_FULLSCREEN_CLASS);
		this.#pseudoContainer = null;
		if (typeof window !== 'undefined') {
			window.removeEventListener('keydown', this.#onPseudoKeydown);
		}
	}

	/** Détache les écouteurs et la minuterie ; idempotent. */
	dispose(): void {
		this.cancelHide();
		this.clearPseudoFullscreen();
		this.#cleanup?.();
		this.#cleanup = null;
		this.#media = null;
	}

	/** Détachement interne avant ré-attachement (ne touche pas à la minuterie). */
	detach(): void {
		this.#cleanup?.();
		this.#cleanup = null;
		this.#media = null;
	}
}

export function createPlayerOsdController(options: PlayerOsdOptions = {}): PlayerOsdController {
	return new PlayerOsdController(options);
}
