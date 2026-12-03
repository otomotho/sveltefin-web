/**
 * Arbitre de session média (issue #38, revue de la PR 142).
 *
 * La référence (`jellyfin-web@6d967b1`) n'a qu'un `playbackManager` : une
 * lecture en remplace toujours une autre, jamais deux sorties audio en
 * parallèle. Ici la vidéo vit dans `VideoPage` et la musique dans un moteur
 * global monté par le layout : cet arbitre est le point de rencontre.
 *
 * Chaque participant s'enregistre avec un `preempt()` qui arrête/pause sa
 * sortie quand l'autre type prend la main. Les composants ne se connaissent
 * pas :
 * - `AudioEngine` réclame `audio` avant de jouer et se met en pause si la
 *   vidéo démarre ;
 * - `VideoPage` réclame `video` quand le média démarre et s'arrête (un seul
 *   `Stopped` #36) si l'audio prend la main ;
 * - `CastMenu` réclame `cast` quand une session receiver joue : la vidéo
 *   locale est mise en pause, aucun contrôle ne pilote deux sorties (#40).
 */
export type PlaybackSessionKind = 'audio' | 'video' | 'cast';

interface Participant {
	readonly kind: PlaybackSessionKind;
	readonly preempt: () => void;
}

export class PlaybackSession {
	#active = $state<PlaybackSessionKind | null>(null);
	#participants: Participant[] = [];
	#videoPlaying = $state(false);

	/** Type qui possède la sortie média, `null` si rien n'est réclamé. */
	get active(): PlaybackSessionKind | null {
		return this.#active;
	}

	/**
	 * Vrai quand un `<video>` joue réellement (ni pause, ni fin). L'écran de
	 * veille s'appuie dessus comme `playbackManager.isPlayingVideo() && !paused()`
	 * (`screensavermanager.js:129-131`) : une vidéo en pause n'empêche pas la veille.
	 */
	get videoPlaying(): boolean {
		return this.#videoPlaying;
	}

	/** Alimenté par la page de lecture au fil des événements du média. */
	setVideoPlaying(playing: boolean): void {
		this.#videoPlaying = playing;
	}

	/** Enregistre le `preempt` d'un participant ; retourne le désabonnement. */
	register(kind: PlaybackSessionKind, preempt: () => void): () => void {
		const participant: Participant = { kind, preempt };
		this.#participants.push(participant);

		return () => {
			this.#participants = this.#participants.filter((entry) => entry !== participant);
		};
	}

	/**
	 * Réclame la sortie. Si un autre type la possédait, son `preempt` est
	 * appelé une seule fois, avant que le nouveau ne démarre.
	 */
	claim(kind: PlaybackSessionKind): void {
		if (this.#active === kind) return;

		const previous = this.#active;
		this.#active = kind;
		if (!previous) return;

		// Copie : un participant peut se désinscrire pendant son `preempt`.
		const handler = [...this.#participants].reverse().find((entry) => entry.kind === previous);
		handler?.preempt();
	}

	/** Libère la sortie si c'est bien ce type qui la possède. */
	release(kind: PlaybackSessionKind): void {
		if (this.#active === kind) this.#active = null;
	}
}

let session: PlaybackSession | null = null;

/** Instance unique, partagée par tout le renderer. */
export function getPlaybackSession(): PlaybackSession {
	session ??= new PlaybackSession();
	return session;
}
