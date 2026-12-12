// Store de connexion — contrat minimal du shell, indépendant de l'authentification.
//
// L'implémentation réelle (jeton, restauration, déconnexion) arrive avec l'issue #12 :
// elle remplacera ce store via `setConnectionStore()` sans que le shell change de
// contrat. Tant qu'aucune session n'est fournie, l'état reste `unknown`, ce qui
// permet d'afficher un chargement sans inventer de connexion.

/**
 * `error` : le serveur mémorisé ne répond pas (réseau, timeout, 5xx). Distinct de
 * `disconnected` (aucune session valide) : l'écran propose « Réessayer » et la
 * liste des serveurs, sans redemander de mot de passe.
 */
export type ConnectionStatus = 'unknown' | 'connected' | 'disconnected' | 'error';

export type ConnectionAccess = 'public' | 'user' | 'admin';

export interface ConnectionUser {
	readonly id: string;
	readonly name: string;
	readonly isAdmin: boolean;
}

export interface ConnectionState {
	readonly status: ConnectionStatus;
	readonly user: ConnectionUser | null;
}

export const UNKNOWN_CONNECTION: ConnectionState = Object.freeze({
	status: 'unknown',
	user: null
});

export const DISCONNECTED_CONNECTION: ConnectionState = Object.freeze({
	status: 'disconnected',
	user: null
});

export const UNAVAILABLE_CONNECTION: ConnectionState = Object.freeze({
	status: 'error',
	user: null
});

export function connectedState(user: ConnectionUser): ConnectionState {
	return Object.freeze({ status: 'connected', user });
}

export function disconnectedState(): ConnectionState {
	return DISCONNECTED_CONNECTION;
}

/** Serveur mémorisé injoignable : reprise sans redemander d'identifiants. */
export function unavailableState(): ConnectionState {
	return UNAVAILABLE_CONNECTION;
}

/** Garde d'accès : `public` passe toujours, `user` exige une session, `admin` un admin. */
export function canAccess(access: ConnectionAccess, state: ConnectionState): boolean {
	if (access === 'public') return true;
	if (state.status !== 'connected') return false;
	if (access === 'user') return true;
	return state.user?.isAdmin === true;
}

export class ConnectionStore {
	#state = $state.raw<ConnectionState>(UNKNOWN_CONNECTION);

	get state(): ConnectionState {
		return this.#state;
	}

	set(next: ConnectionState): void {
		this.#state = next;
	}

	reset(): void {
		this.#state = UNKNOWN_CONNECTION;
	}
}

export function createConnectionStore(
	initial: ConnectionState = UNKNOWN_CONNECTION
): ConnectionStore {
	const store = new ConnectionStore();
	store.set(initial);
	return store;
}

let defaultStore = createConnectionStore();

/** Store courant du shell ; #12 fournira l'implémentation réelle. */
export function getConnectionStore(): ConnectionStore {
	return defaultStore;
}

/** Remplace le store (injection applicative ou tests), sans changer les composants. */
export function setConnectionStore(store: ConnectionStore): void {
	defaultStore = store;
}
