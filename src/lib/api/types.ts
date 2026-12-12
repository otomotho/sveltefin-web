/**
 * Types partagés par les modules de domaine du client API.
 *
 * Chaque domaine (`src/lib/api/domains/*.ts`) exporte une factory qui reçoit ce
 * contexte : le `run()` commun (timeout, abort, retry, trace, erreurs) et
 * l'instance `Api` du SDK. Aucun domaine ne recrée de plomberie HTTP.
 */
import type { Api } from '@jellyfin/sdk';
import type { AxiosResponse } from 'axios';

export interface ApiRequestOptions {
	readonly signal?: AbortSignal;
}

/**
 * Une requête SDK décrite indépendamment de son implémentation : c'est ce que
 * `run()` exécute. `path` sert à la trace et aux messages d'erreur, `query` à
 * la trace (nettoyée des secrets).
 */
export interface ApiOperation<T> {
	readonly method: 'GET' | 'POST' | 'DELETE';
	readonly path: string;
	readonly query?: object;
	readonly send: (signal?: AbortSignal) => Promise<AxiosResponse<T>>;
}

/** Exécuteur commun : une fonction, pas une méthode, pour rester transmissible. */
export type ApiRun = <T>(operation: ApiOperation<T>, options?: ApiRequestOptions) => Promise<T>;

/** Contexte injecté dans chaque factory de domaine. */
export interface ApiContext {
	readonly api: Api;
	readonly run: ApiRun;
	/** Adopte un jeton pour les requêtes suivantes (connexion rapide). */
	readonly setAccessToken: (token: string | null | undefined) => void;
}

/** Encode un segment de chemin (`userId`, `taskId`, `key`…). */
export function encodeSegment(value: string): string {
	return encodeURIComponent(value);
}
