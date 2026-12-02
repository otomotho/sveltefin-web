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
	/** Base de montage du client (ex. `/web`, fournie par `$app/paths`). */
	readonly baseUrl?: string;
}

function browserContainer(): ServiceWorkerContainerLike | undefined {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
	return navigator.serviceWorker as unknown as ServiceWorkerContainerLike;
}

function browserReload(): void {
	if (typeof location !== 'undefined') location.reload();
}

/**
 * Normalise `/web/`, `web` ou `/` en racine sans slash final, sauf racine vide.
 * L'URL d'enregistrement est absolue : `navigator.serviceWorker.register` résout un
 * chemin relatif contre le document (le crawler drop-in le prendrait pour un import
 * de chunk), alors qu'un chemin absolu ne prête à aucune ambiguïté.
 */
function rootOf(base: string): string {
	const trimmed = base.replace(/\/+$/, '');
	if (trimmed.length === 0 || trimmed === '/' || trimmed === '.') return '';
	return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export class ServiceWorkerUpdates {
	#status = $state<ServiceWorkerUpdateStatus>('idle');
	#container: ServiceWorkerContainerLike | undefined;
	#reload: () => void;
	#root: string;
	#waiting: ServiceWorkerWorkerLike | null = null;

	constructor(options: ServiceWorkerUpdatesOptions = {}) {
		this.#container = options.container ?? browserContainer();
		this.#reload = options.reload ?? browserReload;
		this.#root = rootOf(options.baseUrl ?? '/');
	}

	get status(): ServiceWorkerUpdateStatus {
		return this.#status;
	}

	/** URL absolue du worker, ex. `/web/sw.js`. */
	get url(): string {
		return `${this.#root}/sw.js`;
	}

	/** Scope explicite, ex. `/web/` — le scope relatif dépend du document. */
	get scope(): string {
		return `${this.#root}/`;
	}

	/** Enregistre le worker ; une panne d'enregistrement n'affecte pas l'application. */
	async start(): Promise<void> {
		const container = this.#container;
		if (!container) return;

		try {
			const registration = await container.register(this.url, { scope: this.scope });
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
