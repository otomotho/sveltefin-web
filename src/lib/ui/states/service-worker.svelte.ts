// Mise à jour du service worker : proposée, jamais forcée.
//
// Le service worker installé en attente n'est activé que si l'utilisateur choisit
// « Recharger ». Tant qu'il ne le fait pas, l'onglet continue de servir la version
// courante depuis son cache ; le rechargement qui suit la prise de contrôle ne mélange
// donc jamais deux builds (cf. `sw-version.ts`).

export type ServiceWorkerUpdateStatus = 'idle' | 'available';

export interface ServiceWorkerWorkerLike {
	readonly state: string;
	addEventListener(type: 'statechange', listener: () => void): void;
	postMessage(message: unknown): void;
}

export interface ServiceWorkerRegistrationLike {
	readonly waiting: ServiceWorkerWorkerLike | null;
	readonly installing: ServiceWorkerWorkerLike | null;
	addEventListener(type: 'updatefound', listener: () => void): void;
}

export interface ServiceWorkerContainerLike {
	readonly controller: ServiceWorkerWorkerLike | null;
	register(url: string, options?: { scope?: string }): Promise<ServiceWorkerRegistrationLike>;
	addEventListener(type: 'controllerchange', listener: () => void): void;
}

export interface ServiceWorkerUpdatesOptions {
	readonly container?: ServiceWorkerContainerLike;
	readonly reload?: () => void;
}

function browserContainer(): ServiceWorkerContainerLike | undefined {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
	return navigator.serviceWorker as unknown as ServiceWorkerContainerLike;
}

function browserReload(): void {
	if (typeof location !== 'undefined') location.reload();
}

export class ServiceWorkerUpdates {
	#status = $state<ServiceWorkerUpdateStatus>('idle');
	#container: ServiceWorkerContainerLike | undefined;
	#reload: () => void;
	#waiting: ServiceWorkerWorkerLike | null = null;

	constructor(options: ServiceWorkerUpdatesOptions = {}) {
		this.#container = options.container ?? browserContainer();
		this.#reload = options.reload ?? browserReload;
	}

	get status(): ServiceWorkerUpdateStatus {
		return this.#status;
	}

	/** Enregistre le worker ; une panne d'enregistrement n'affecte pas l'application. */
	async start(url = './sw.js'): Promise<void> {
		const container = this.#container;
		if (!container) return;

		try {
			const registration = await container.register(url, { scope: './' });
			this.#track(registration);
			this.#announce(registration.waiting);
		} catch {
			// Pas de service worker : l'application fonctionne, simplement sans cache hors ligne.
		}
	}

	/** Active la version en attente puis recharge l'onglet, sur action explicite. */
	apply(): void {
		const container = this.#container;
		const waiting = this.#waiting;
		if (!container || !waiting) return;

		container.addEventListener('controllerchange', () => this.#reload());
		waiting.postMessage({ type: 'SKIP_WAITING' });
		this.#status = 'idle';
		this.#waiting = null;
	}

	/** Reporte : la version attend, l'onglet courant ne change pas. */
	dismiss(): void {
		this.#status = 'idle';
		this.#waiting = null;
	}

	#track(registration: ServiceWorkerRegistrationLike): void {
		registration.addEventListener('updatefound', () => {
			const installing = registration.installing;
			if (!installing) return;

			installing.addEventListener('statechange', () => {
				if (installing.state === 'installed') this.#announce(installing);
			});
		});
	}

	#announce(worker: ServiceWorkerWorkerLike | null): void {
		// Sans client contrôlé, il s'agit de la première installation : rien à proposer.
		if (!worker || !this.#container?.controller) return;

		this.#waiting = worker;
		this.#status = 'available';
	}
}
