/**
 * « Vous regardez toujours ? » (#42), repris de
 * `jellyfin-web@6d967b1/src/plugins/stillWatching/{plugin.ts,constants.ts}`.
 *
 * La référence intercepte chaque épisode avant sa lecture (`preplayintercept`) :
 * - à la première lecture d'une session, elle remet le compteur et l'heure à zéro ;
 * - le dialogue apparaît quand la session dure au moins `duration` **et** que
 *   l'inactivité atteint `duration` ou que `count` items ont été joués ;
 * - « Continuer » remet la session à zéro et ajoute l'item courant ; « Arrêter »
 *   ne relance pas la lecture et n'ajoute rien.
 *
 * Seuls les épisodes déclenchent le dialogue (`SUPPORTED_ITEM_TYPES`).
 */

/** `constants.ts` : `MILLISECONDS_PER_HOUR`. */
export const MILLISECONDS_PER_HOUR = 3_600_000;

export interface StillWatchingInfo {
	readonly count: number;
	readonly duration: number;
}

/** Table exacte de `StillWatchingConfiguration` (`constants.ts`). */
export const STILL_WATCHING_CONFIGURATION = Object.freeze({
	disabled: Object.freeze({ count: Number.POSITIVE_INFINITY, duration: Number.POSITIVE_INFINITY }),
	short: Object.freeze({ count: 2, duration: 1 * MILLISECONDS_PER_HOUR }),
	default: Object.freeze({ count: 3, duration: 1.5 * MILLISECONDS_PER_HOUR }),
	long: Object.freeze({ count: 5, duration: 2.5 * MILLISECONDS_PER_HOUR }),
	veryLong: Object.freeze({ count: 8, duration: 4 * MILLISECONDS_PER_HOUR })
} satisfies Record<string, StillWatchingInfo>);

export type StillWatchingOption = keyof typeof STILL_WATCHING_CONFIGURATION;

export type StillWatchingVerdict = 'play' | 'prompt';

export interface StillWatchingInput {
	readonly itemId?: string | null;
	readonly itemType?: string | null;
	/** Valeur brute de la préférence `stillWatchingPrompt`. */
	readonly option: string | null | undefined;
	readonly now: number;
	/** Inactivité mesurée par `IdleTracker` au moment de la décision. */
	readonly idleMs: number;
}

function isOption(value: string | null | undefined): value is StillWatchingOption {
	return (
		value === 'disabled' ||
		value === 'short' ||
		value === 'default' ||
		value === 'long' ||
		value === 'veryLong'
	);
}

/**
 * Session de lecture d'une page. Une instance par montage de `VideoPage` : elle
 * survit aux enchaînements d'épisodes et repart vierge au démontage.
 */
export class StillWatchingSession {
	#sessionStart: number | null = null;
	#played = new Set<string>();

	/** Nombre d'items comptés depuis la dernière remise à zéro. */
	get playedCount(): number {
		return this.#played.size;
	}

	/** Remet la session à zéro (premier item, « Continuer », nouvelle page). */
	reset(now: number): void {
		this.#sessionStart = now;
		this.#played.clear();
	}

	/**
	 * Décision avant la lecture d'un item. Un verdict `play` compte l'item,
	 * comme la référence qui l'ajoute en fin d'interception ; un verdict
	 * `prompt` ne le compte pas tant que l'utilisateur n'a pas continué.
	 */
	evaluate(input: StillWatchingInput): StillWatchingVerdict {
		const option = input.option ?? undefined;
		if (!isOption(option) || option === 'disabled') return 'play';
		if (!input.itemId || input.itemType !== 'Episode') return 'play';

		if (this.#sessionStart === null) this.reset(input.now);

		const info = STILL_WATCHING_CONFIGURATION[option];
		const sessionDuration = Math.max(0, input.now - (this.#sessionStart ?? input.now));

		if (
			sessionDuration >= info.duration &&
			(Math.max(0, input.idleMs) >= info.duration || this.#played.size >= info.count)
		) {
			return 'prompt';
		}

		this.#played.add(input.itemId);
		return 'play';
	}

	/** « Continuer » : la session repart de maintenant et compte l'item. */
	continueAfterPrompt(itemId: string | null | undefined, now: number): void {
		this.reset(now);
		if (itemId) this.#played.add(itemId);
	}

	/** « Arrêter » : rien n'est ajouté, la page arrête la lecture. */
	stop(): void {
		// Volontairement vide : garder les compteurs permet de tracer la décision,
		// et une nouvelle page repart d'une instance neuve.
	}
}
