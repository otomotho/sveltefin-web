/**
 * Téléchargement de texte brut (sous-titres SRT/VTT/ASS) hors du client JSON.
 *
 * Les sous-titres sont servis par le même serveur Jellyfin, mais pas en JSON :
 * `fetch` ne peut pas passer par le pipeline Axios du client. Ce module reste
 * dans `src/lib/api/`, seul endroit autorisé à faire du HTTP direct, et
 * n'attache **jamais** le jeton à une URL absolue externe (`IsExternalUrl`).
 */
import { ApiRequestError } from './errors.js';

export interface FetchTextResourceOptions {
	readonly baseUrl: string;
	readonly accessToken?: string | null;
	readonly signal?: AbortSignal;
	readonly timeoutMs?: number;
}

const DEFAULT_TEXT_TIMEOUT_MS = 15_000;

function isAbsoluteUrl(url: string): boolean {
	return /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
}

function withToken(url: string, accessToken: string | null | undefined): string {
	const token = accessToken?.trim();
	if (!token) return url;

	try {
		const parsed = new URL(url);
		if (!parsed.searchParams.has('api_key') && !parsed.searchParams.has('ApiKey')) {
			parsed.searchParams.set('ApiKey', token);
		}
		return parsed.toString();
	} catch {
		return url;
	}
}

/**
 * Rend le corps texte d'une ressource. Une URL relative est résolue contre
 * `baseUrl` et reçoit `ApiKey` ; une URL absolue est chargée telle quelle, sans
 * jeton, pour ne pas le fuiter vers un hébergeur de sous-titres tiers.
 */
export async function fetchTextResource(
	url: string,
	options: FetchTextResourceOptions
): Promise<string> {
	if (!url?.trim()) throw new ApiRequestError('notFound', '/Subtitles');

	const absolute = isAbsoluteUrl(url);
	const target = absolute
		? url
		: withToken(
				`${options.baseUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`,
				options.accessToken
			);

	const controller = new AbortController();
	const timeoutMs = options.timeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS;
	const timer =
		timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
	const onExternalAbort = () => controller.abort();
	options.signal?.addEventListener('abort', onExternalAbort, { once: true });

	let path = '/Subtitles';
	try {
		path = new URL(target).pathname;
	} catch {
		// URL illisible : le message d'erreur reste neutre.
	}

	try {
		const response = await fetch(target, {
			method: 'GET',
			headers: { Accept: 'text/plain, text/vtt, */*' },
			signal: controller.signal
		});

		if (!response.ok) {
			const kind =
				response.status === 401
					? 'unauthorized'
					: response.status === 404
						? 'notFound'
						: 'server';
			throw new ApiRequestError(kind, path, { status: response.status });
		}

		return await response.text();
	} catch (caught) {
		if (caught instanceof ApiRequestError) throw caught;
		if (controller.signal.aborted) {
			throw new ApiRequestError(options.signal?.aborted ? 'aborted' : 'timeout', path);
		}
		throw new ApiRequestError('network', path, {
			causeText: caught instanceof Error ? caught.message : String(caught)
		});
	} finally {
		if (timer !== undefined) clearTimeout(timer);
		options.signal?.removeEventListener('abort', onExternalAbort);
	}
}
