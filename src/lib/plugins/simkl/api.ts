/**
 * Client HTTP du plugin Simkl (PIN flow + notes).
 *
 * Contrat relu le 2026-12-08 dans `https://api.simkl.org/openapi.json` :
 * - `client_id`, `app-name`, `app-version` sont des paramètres de **query**
 *   obligatoires sur chaque appel ; `User-Agent` est un header obligatoire ;
 * - `POST /sync/ratings` attend `{ movies|shows: [{ rating: 1–10, ids: … }] }` ;
 * - `POST /sync/ratings/remove` attend le même corps **sans `rating`** ;
 * - les deux appels authentifiés exigent `Authorization: Bearer <token>`.
 *
 * Aucun historique (« vu ») n'est envoyé ici : seul le plugin Simkl de
 * Jellyfin s'en charge (ADR-0017).
 */
import { APP_VERSION } from '../../version.js';
import type { SimklSettings, SimklTarget } from './model.js';

const DEFAULT_BASE_URL = 'https://api.simkl.com';
const DEFAULT_APP_NAME = 'sveltefin-web';

export interface SimklClientConfig extends SimklSettings {
	readonly appName?: string;
	readonly appVersion?: string;
	readonly baseUrl?: string;
	readonly fetchImpl?: typeof fetch;
}

export type SimklErrorKind = 'auth' | 'retryable' | 'permanent' | 'network';

export class SimklError extends Error {
	constructor(
		readonly kind: SimklErrorKind,
		message: string,
		readonly status?: number
	) {
		super(message);
		this.name = 'SimklError';
	}
}

export interface PinCode {
	readonly userCode: string;
	readonly verificationUri: string;
	readonly expiresIn: number;
	readonly interval: number;
}

export type PinPollResult =
	| { readonly status: 'pending' }
	| { readonly status: 'ok'; readonly token: string }
	| { readonly status: 'expired' };

function resolveAppName(config: SimklClientConfig): string {
	return config.appName?.trim() || DEFAULT_APP_NAME;
}

function resolveAppVersion(config: SimklClientConfig): string {
	return config.appVersion?.trim() || APP_VERSION;
}

function baseUrl(config: SimklClientConfig): string {
	return (config.baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

/** URL signée : query `client_id`, `app-name`, `app-version` dans cet ordre. */
export function simklUrl(config: SimklClientConfig, path: string): string {
	const url = new URL(`${baseUrl(config)}${path}`);
	url.searchParams.set('client_id', config.clientId);
	url.searchParams.set('app-name', resolveAppName(config));
	url.searchParams.set('app-version', resolveAppVersion(config));
	return url.toString();
}

function userAgent(config: SimklClientConfig): string {
	return `${resolveAppName(config)}/${resolveAppVersion(config)}`;
}

function ids(target: SimklTarget): Record<string, string> {
	return { [target.idKey]: target.idValue };
}

export function ratingBody(target: SimklTarget, rating: number): Record<string, unknown> {
	return { [target.kind]: [{ rating, ids: ids(target) }] };
}

export function removeBody(target: SimklTarget): Record<string, unknown> {
	return { [target.kind]: [{ ids: ids(target) }] };
}

async function call(
	config: SimklClientConfig,
	path: string,
	init: { method: 'GET' | 'POST'; token?: string | null; body?: unknown } = { method: 'GET' }
): Promise<Record<string, unknown>> {
	const headers: Record<string, string> = {
		Accept: 'application/json',
		'User-Agent': userAgent(config)
	};
	if (init.token) headers.Authorization = `Bearer ${init.token}`;
	if (init.body !== undefined) headers['Content-Type'] = 'application/json';

	let response: Response;
	try {
		// Simkl est un service externe : ce plugin est le seul accès réseau hors Jellyfin.
		// eslint-disable-next-line no-restricted-globals
		response = await (config.fetchImpl ?? fetch)(simklUrl(config, path), {
			method: init.method,
			headers,
			body: init.body === undefined ? undefined : JSON.stringify(init.body)
		});
	} catch (error) {
		throw new SimklError('network', `Simkl ${path} : ${String(error)}`);
	}

	if (!response.ok) {
		const kind: SimklErrorKind =
			response.status === 401
				? 'auth'
				: response.status === 429 || response.status >= 500
					? 'retryable'
					: 'permanent';
		throw new SimklError(kind, `Simkl ${path} : HTTP ${response.status}`, response.status);
	}

	try {
		const payload: unknown = await response.json();
		return isRecord(payload) ? payload : {};
	} catch {
		return {};
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `GET /oauth/pin` — code à saisir sur simkl.com. */
export async function requestPin(config: SimklClientConfig): Promise<PinCode> {
	const payload = await call(config, '/oauth/pin');
	const userCode = typeof payload.user_code === 'string' ? payload.user_code : '';
	const verificationUri = typeof payload.verification_uri === 'string' ? payload.verification_uri : '';
	const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 900;
	const interval = typeof payload.interval === 'number' ? payload.interval : 5;

	if (payload.result !== 'OK' || !userCode || !verificationUri) {
		throw new SimklError('permanent', 'Simkl /oauth/pin : réponse invalide');
	}

	return { userCode, verificationUri, expiresIn, interval };
}

/** `GET /oauth/pin/{user_code}` — `pending`, `ok` (token) ou `expired`. */
export async function pollPin(
	userCode: string,
	config: SimklClientConfig
): Promise<PinPollResult> {
	const payload = await call(config, `/oauth/pin/${encodeURIComponent(userCode)}`);

	if (payload.result === 'OK' && typeof payload.access_token === 'string' && payload.access_token) {
		return { status: 'ok', token: payload.access_token };
	}

	// Un code inconnu ou déjà consommé renvoie la forme d'initialisation.
	if (typeof payload.device_code === 'string') return { status: 'expired' };
	if (payload.result === 'KO') return { status: 'pending' };

	return { status: 'expired' };
}

/** `POST /sync/ratings` — pose la note (1–10). */
export async function pushRating(
	target: SimklTarget,
	rating: number,
	token: string,
	config: SimklClientConfig
): Promise<void> {
	if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
		throw new SimklError('permanent', 'Simkl : note hors 1–10');
	}
	await call(config, '/sync/ratings', {
		method: 'POST',
		token,
		body: ratingBody(target, rating)
	});
}

/** `POST /sync/ratings/remove` — retire la note (ids seuls, jamais 0). */
export async function removeRating(
	target: SimklTarget,
	token: string,
	config: SimklClientConfig
): Promise<void> {
	await call(config, '/sync/ratings/remove', {
		method: 'POST',
		token,
		body: removeBody(target)
	});
}
