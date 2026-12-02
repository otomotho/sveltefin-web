// Détection du mode hors ligne par événements navigateur, sans polling.
//
// `navigator.onLine` ne dit pas si le serveur répond, mais il est la seule source
// synchrone et instantanée ; les événements `online`/`offline` évitent toute sonde
// périodique. Une action qui échoue parce que le réseau est tombé est rejouée par
// `ReconnectRetry` au retour de la connexion.

export interface NetworkEventTarget {
	addEventListener(type: 'online' | 'offline', listener: () => void): void;
	removeEventListener(type: 'online' | 'offline', listener: () => void): void;
}

export interface NetworkStatusOptions {
	/** Cible des événements ; `window` par défaut. */
	readonly target?: NetworkEventTarget;
	/** Sonde synchrone ; `navigator.onLine` par défaut. */
	readonly probe?: () => boolean;
}

type ChangeListener = (online: boolean) => void;

function browserTarget(): NetworkEventTarget | undefined {
	return typeof window === 'undefined' ? undefined : window;
}

function browserProbe(): boolean {
	return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export class NetworkStatus {
	#online = $state(true);
	#target: NetworkEventTarget | undefined;
	#probe: () => boolean;
	#listeners: ChangeListener[] = [];
	#removeListeners: (() => void) | null = null;

	constructor(options: NetworkStatusOptions = {}) {
		this.#target = options.target ?? browserTarget();
		this.#probe = options.probe ?? browserProbe;
		this.#online = this.#probe();
	}

	get online(): boolean {
		return this.#online;
	}

	/** Branche les événements ; retourne la fonction de désabonnement. */
	start(): () => void {
		if (this.#removeListeners) return this.#removeListeners;

		const target = this.#target;
		if (!target) return () => {};

		target.addEventListener('online', this.#onOnline);
		target.addEventListener('offline', this.#onOffline);
		this.#set(this.#probe());

		this.#removeListeners = () => {
			target.removeEventListener('online', this.#onOnline);
			target.removeEventListener('offline', this.#onOffline);
			this.#removeListeners = null;
		};

		return this.#removeListeners;
	}

	onChange(listener: ChangeListener): () => void {
		this.#listeners.push(listener);
		return () => {
			this.#listeners = this.#listeners.filter((candidate) => candidate !== listener);
		};
	}

	#onOnline = (): void => {
		this.#set(true);
	};

	#onOffline = (): void => {
		this.#set(false);
	};

	#set(online: boolean): void {
		if (this.#online === online) return;

		this.#online = online;
		for (const listener of this.#listeners) listener(online);
	}
}
