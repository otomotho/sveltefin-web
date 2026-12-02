// Reprise d'une action après reconnexion.
//
// Une action démarrée hors ligne est mise en attente. Au retour du réseau :
// - idempotente (lecture, rafraîchissement) : rejouée automatiquement ;
// - non idempotente (envoi, paiement, mutation) : l'utilisateur doit confirmer avec
//   « Réessayer », jamais de double effet silencieux.

import type { NetworkStatus } from './network.svelte.js';

export type ReconnectStatus = 'idle' | 'queued' | 'needs-confirmation';

export interface ReconnectRetryOptions<T> {
	readonly network: NetworkStatus;
	/** Une action idempotente peut être rejouée sans conséquence. */
	readonly idempotent: boolean;
	readonly run: () => Promise<T>;
}

export class ReconnectRetry<T = void> {
	#status = $state<ReconnectStatus>('idle');
	#network: NetworkStatus;
	#idempotent: boolean;
	#run: () => Promise<T>;
	#unsubscribe: () => void;

	constructor(options: ReconnectRetryOptions<T>) {
		this.#network = options.network;
		this.#idempotent = options.idempotent;
		this.#run = options.run;
		this.#unsubscribe = options.network.onChange((online) => {
			if (online) void this.#resume();
		});
	}

	get status(): ReconnectStatus {
		return this.#status;
	}

	/**
	 * Exécute l'action ; hors ligne, la garde en attente et retourne `null`.
	 * Une erreur pendant que le réseau est tombé est également mise en attente.
	 */
	async execute(): Promise<T | null> {
		if (!this.#network.online) {
			this.#status = 'queued';
			return null;
		}

		try {
			const result = await this.#run();
			this.#status = 'idle';
			return result;
		} catch (error) {
			if (!this.#network.online) {
				this.#status = 'queued';
				return null;
			}

			throw error;
		}
	}

	/** Reprise manuelle : appelée par le bouton « Réessayer ». */
	async retry(): Promise<T | null> {
		this.#status = 'idle';
		return this.execute();
	}

	dispose(): void {
		this.#unsubscribe();
	}

	async #resume(): Promise<void> {
		if (this.#status !== 'queued') return;

		if (!this.#idempotent) {
			this.#status = 'needs-confirmation';
			return;
		}

		try {
			await this.#run();
			this.#status = 'idle';
		} catch {
			this.#status = 'needs-confirmation';
		}
	}
}
