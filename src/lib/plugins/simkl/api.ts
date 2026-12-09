/**
 * Client HTTP du plugin Simkl (AUTH V2 device flow + notes).
 *
 * Contrat relu le 2026-12-09 sur `https://api.simkl.org` :
 * - `POST /oauth2/device` (form) démarre le flow et rend `device_code`,
 *   `user_code`, `verification_uri(_complete)`, `expires_in`, `interval` ;
 * - `POST /oauth2/token` (form) sert au poll (`grant_type=
 *   urn:ietf:params:oauth:grant-type:device_code`), au rafraîchissement
 *   (`refresh_token`) et rend `access_token` (7 j) + `refresh_token` (180 j) ;
 * - `client_id`, `app-name`, `app-version` sont des paramètres de **query**
 *   obligatoires sur les appels de données ; `User-Agent` est un header
 *   obligatoire ;
 * - `POST /sync/ratings` attend `{ movies|shows: [{ rating: 1–10, ids: … }] }` ;
 * - `POST /sync/ratings/remove` attend le même corps **sans `rating`** ;
 * - les appels authentifiés exigent `Authorization: Bearer <access_token>`.
 *
 * Le device flow n'utilise pas PKCE : le `device_code` est lui-même le secret,
 * lié au `client_id` côté serveur. Aucun historique (« vu ») n'est envoyé ici :
 * seul le plugin Simkl de Jellyfin s'en charge (ADR-0017).
 */
import { APP_VERSION } from '../../version.js';
import type { SimklSettings, SimklTarget } from './model.js';

const DEFAULT_BASE_URL = 'https://api.simkl.com';
const DEFAULT_APP_NAME = 'sveltefin-web';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const SCOPE = 'media:read media:write';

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

export interface DeviceCode {
	readonly deviceCode: string;
	readonly userCode: string;
	readonly verificationUri: string;
	readonly verificationUriComplete: string;
	readonly expiresIn: number;
	readonly interval: number;
}

/** Réponse de `POST /oauth2/token` pour les grants `device_code` et `refresh_token`. */
export interface TokenGrant {
	readonly accessToken: string;
	readonly refreshToken: string;
	readonly expiresIn: number;
	readonly scope: string;
}

export type DevicePollResult =
	| { readonly status: 'pending' }
	| { readonly status: 'slow_down' }
	| { readonly status: 'expired' }
	| { readonly status: 'ok'; readonly grant: TokenGrant };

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
		throw new SimklError(
			kindForStatus(response.status),
			`Simkl ${path} : HTTP ${response.status}`,
			response.status
		);
	}

	return readJson(response);
}

function kindForStatus(status: number): SimklErrorKind {
	if (status === 401) return 'auth';
	if (status === 429 || status >= 500) return 'retryable';
	return 'permanent';
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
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

/** Requête `application/x-www-form-urlencoded` des endpoints OAuth 2.0. */
async function postForm(
	config: SimklClientConfig,
	path: string,
	fields: Record<string, string>
): Promise<Response> {
	try {
		// Simkl est un service externe : ce plugin est le seul accès réseau hors Jellyfin.
		// eslint-disable-next-line no-restricted-globals
		return await (config.fetchImpl ?? fetch)(`${baseUrl(config)}${path}`, {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/x-www-form-urlencoded',
				'User-Agent': userAgent(config)
			},
			body: new URLSearchParams(fields).toString()
		});
	} catch (error) {
		throw new SimklError('network', `Simkl ${path} : ${String(error)}`);
	}
}

function tokenGrant(payload: Record<string, unknown>, refreshFallback = ''): TokenGrant | null {
	const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
	const refreshToken =
		typeof payload.refresh_token === 'string' && payload.refresh_token
			? payload.refresh_token
			: refreshFallback;
	const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 0;
	const scope = typeof payload.scope === 'string' ? payload.scope : '';
	if (!accessToken || !refreshToken) return null;
	return { accessToken, refreshToken, expiresIn, scope };
}

/** `POST /oauth2/device` — code à saisir sur simkl.com (AUTH V2). */
export async function requestDeviceCode(config: SimklClientConfig): Promise<DeviceCode> {
	const response = await postForm(config, '/oauth2/device', {
		client_id: config.clientId,
		scope: SCOPE
	});
	const payload = await readJson(response);
	if (!response.ok) {
		throw new SimklError(
			kindForStatus(response.status),
			`Simkl /oauth2/device : HTTP ${response.status}`,
			response.status
		);
	}

	const deviceCode = typeof payload.device_code === 'string' ? payload.device_code : '';
	const userCode = typeof payload.user_code === 'string' ? payload.user_code : '';
	const verificationUri =
		typeof payload.verification_uri === 'string' ? payload.verification_uri : '';
	const verificationUriComplete =
		typeof payload.verification_uri_complete === 'string' && payload.verification_uri_complete
			? payload.verification_uri_complete
			: verificationUri;
	const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 900;
	const interval = typeof payload.interval === 'number' ? payload.interval : 5;

	if (!deviceCode || !userCode || !verificationUri) {
		throw new SimklError('permanent', 'Simkl /oauth2/device : réponse invalide');
	}

	return {
		deviceCode,
		userCode,
		verificationUri,
		verificationUriComplete,
		expiresIn,
		interval
	};
}

/** `POST /oauth2/token` avec `grant_type=device_code` : un poll. */
export async function pollDeviceToken(
	deviceCode: string,
	config: SimklClientConfig
): Promise<DevicePollResult> {
	const response = await postForm(config, '/oauth2/token', {
		grant_type: DEVICE_GRANT,
		client_id: config.clientId,
		device_code: deviceCode
	});
	const payload = await readJson(response);

	if (response.ok) {
		const grant = tokenGrant(payload);
		if (!grant) throw new SimklError('permanent', 'Simkl /oauth2/token : réponse invalide');
		return { status: 'ok', grant };
	}

	const error = typeof payload.error === 'string' ? payload.error : '';
	if (error === 'authorization_pending') return { status: 'pending' };
	if (error === 'slow_down') return { status: 'slow_down' };
	if (error === 'expired_token') return { status: 'expired' };

	throw new SimklError(
		response.status === 401 || error === 'invalid_client'
			? 'auth'
			: kindForStatus(response.status),
		`Simkl /oauth2/token : ${error || `HTTP ${response.status}`}`,
		response.status
	);
}

/** `POST /oauth2/token` avec `grant_type=refresh_token` : nouveau jeton d'accès. */
export async function refreshTokens(
	refreshToken: string,
	config: SimklClientConfig
): Promise<TokenGrant> {
	const response = await postForm(config, '/oauth2/token', {
		grant_type: 'refresh_token',
		client_id: config.clientId,
		refresh_token: refreshToken
	});
	const payload = await readJson(response);

	if (!response.ok) {
		const error = typeof payload.error === 'string' ? payload.error : '';
		throw new SimklError(
			response.status === 401 || error === 'invalid_grant' || error === 'invalid_client'
				? 'auth'
				: kindForStatus(response.status),
			`Simkl /oauth2/token (refresh) : ${error || `HTTP ${response.status}`}`,
			response.status
		);
	}

	// Le refresh token ne tourne pas : le même revient, sinon on garde le nôtre.
	const grant = tokenGrant(payload, refreshToken);
	if (!grant) throw new SimklError('permanent', 'Simkl /oauth2/token (refresh) : réponse invalide');
	return grant;
}

/** `POST /oauth2/revoke` — best effort à la déconnexion. */
export async function revokeToken(token: string, config: SimklClientConfig): Promise<void> {
	try {
		await postForm(config, '/oauth2/revoke', { client_id: config.clientId, token });
	} catch {
		// Le jeton local est effacé quand même ; la révocation est un plus.
	}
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
