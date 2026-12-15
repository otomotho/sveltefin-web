/**
 * État des bibliothèques pour la navigation principale.
 *
 * Même contrat que l'accueil : `GET /UserViews` via le client API existant,
 * jamais de requête directe. Tant que les vues ne sont pas chargées (ou en
 * échec), la navigation rend le repli générique de `nav.ts`.
 */
import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';
import { buildNavItems, type NavItem } from './nav.js';

export type NavApi = Pick<JellyfinApiClient, 'getViews'>;
export type NavStatus = 'idle' | 'loading' | 'ready' | 'error';

export class NavStore {
	#client: NavApi | null = null;
	#userId: string | null = null;
	#views = $state.raw<readonly BaseItemDto[] | null>(null);
	#status = $state.raw<NavStatus>('idle');
	#loadPromise: Promise<void> | null = null;
	#generation = 0;

	get status(): NavStatus {
		return this.#status;
	}

	get items(): readonly NavItem[] {
		return buildNavItems(this.#views);
	}

	/**
	 * Associe la session courante. Retourne `true` seulement si la cible change,
	 * pour qu'un effet Svelte ne relance pas la requête à chaque rendu.
	 */
	configure(client: NavApi | null, userId: string | null): boolean {
		if (this.#client === client && this.#userId === userId) return false;

		this.#client = client;
		this.#userId = userId;
		this.#views = null;
		this.#status = 'idle';
		this.#loadPromise = null;
		this.#generation += 1;
		return true;
	}

	/** Charge les vues ; ne jette jamais, l'échec laisse le repli en place. */
	async load(): Promise<void> {
		if (this.#loadPromise) return this.#loadPromise;

		const client = this.#client;
		const userId = this.#userId;
		if (!client || !userId) {
			this.#views = null;
			this.#status = 'idle';
			return;
		}

		const generation = this.#generation;
		this.#status = 'loading';

		const promise = (async () => {
			try {
				const result = await client.getViews({ userId });
				if (generation !== this.#generation) return;
				this.#views = result.Items ?? [];
				this.#status = 'ready';
			} catch {
				if (generation !== this.#generation) return;
				this.#views = null;
				this.#status = 'error';
			}
		})().finally(() => {
			if (this.#loadPromise === promise) this.#loadPromise = null;
		});

		this.#loadPromise = promise;
		return promise;
	}
}
