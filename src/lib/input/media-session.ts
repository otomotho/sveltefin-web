// Media Session API : actions système et métadonnées.
//
// La référence (`mediaSessionSubscriber.ts`) enregistre `play`, `pause`,
// `previoustrack`, `nexttrack`, `stop`, `seekto`, `seekbackward` et
// `seekforward`. Le contrat M1 se limite aux six actions nécessaires au
// lecteur ; l'implémentation réelle du lecteur arrive en M3 et fournit ses
// `PlaybackCommands` sans que ce module change.
//
// Le module ne touche pas `navigator` : la session est injectée. Les
// navigateursTV anciens qui lèvent sur une action non supportée sont tolérés
// action par action.

export const MEDIA_SESSION_ACTIONS = [
	'play',
	'pause',
	'seekbackward',
	'seekforward',
	'previoustrack',
	'nexttrack'
] as const;

export type MediaSessionActionName = (typeof MEDIA_SESSION_ACTIONS)[number];

/** Commandes du lecteur, injectables : le lecteur réel arrive en M3. */
export interface PlaybackCommands {
	play(): void;
	pause(): void;
	seekBackward(seconds?: number): void;
	seekForward(seconds?: number): void;
	previousTrack(): void;
	nextTrack(): void;
}

/** Sous-ensemble de `MediaSession` utilisé ici, pour les tests et les shells natifs. */
export interface MediaSessionLike {
	metadata: MediaMetadata | null;
	setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void;
}

/** Métadonnées acceptées, alignées sur `MediaMetadataInit`. */
export type MediaSessionMetadata = MediaMetadataInit;

export interface BindMediaSessionOptions {
	/** Pas de seek quand le système n'en fournit pas. */
	readonly seekStepSeconds?: number;
}

export interface MediaSessionBinding {
	/** Publie les métadonnées courantes ; `null` les efface. */
	setMetadata(metadata: MediaSessionMetadata | null): void;
	/** Retire les handlers et les métadonnées ; idempotent. */
	dispose(): void;
}

const DEFAULT_SEEK_STEP_SECONDS = 10;

type MediaMetadataConstructor = new (init?: MediaMetadataInit) => MediaMetadata;

function createMetadata(metadata: MediaSessionMetadata): MediaMetadata {
	const Constructor = (globalThis as { MediaMetadata?: MediaMetadataConstructor }).MediaMetadata;
	if (typeof Constructor === 'function') return new Constructor(metadata);

	// Environnement sans `MediaMetadata` (tests, anciens navigateurs TV) : la
	// forme des métadonnées suffit aux implémentations qui les relisent.
	return { ...metadata } as unknown as MediaMetadata;
}

/** Applique des métadonnées à une session injectée (ou les efface). */
export function applyMediaMetadata(
	session: MediaSessionLike,
	metadata: MediaSessionMetadata | null
): void {
	session.metadata = metadata ? createMetadata(metadata) : null;
}

/**
 * Relie les actions Media Session aux commandes fournies.
 * Une action refusée par le navigateur n'empêche pas les autres.
 */
export function bindMediaSession(
	session: MediaSessionLike,
	commands: PlaybackCommands,
	options: BindMediaSessionOptions = {}
): MediaSessionBinding {
	const seekStep = options.seekStepSeconds ?? DEFAULT_SEEK_STEP_SECONDS;
	const attached: MediaSessionActionName[] = [];

	function register(action: MediaSessionActionName, handler: MediaSessionActionHandler): void {
		try {
			session.setActionHandler(action, handler);
			attached.push(action);
		} catch {
			// Action non supportée par ce navigateur : on ignore uniquement celle-ci.
		}
	}

	register('play', () => commands.play());
	register('pause', () => commands.pause());
	register('seekbackward', (details) => {
		commands.seekBackward(details.seekOffset ?? seekStep);
	});
	register('seekforward', (details) => {
		commands.seekForward(details.seekOffset ?? seekStep);
	});
	register('previoustrack', () => commands.previousTrack());
	register('nexttrack', () => commands.nextTrack());

	let disposed = false;

	return {
		setMetadata(metadata: MediaSessionMetadata | null): void {
			applyMediaMetadata(session, metadata);
		},

		dispose(): void {
			if (disposed) return;
			disposed = true;

			for (const action of attached) {
				try {
					session.setActionHandler(action, null);
				} catch {
					// Le navigateur peut avoir déjà oublié l'action ; rien à retirer.
				}
			}

			applyMediaMetadata(session, null);
		}
	};
}
