/**
 * Handlers MSW de la recherche, partagés par les tests du store et de l'écran.
 *
 * Les réponses suivent la référence `jellyfin-web@6d967b1`
 * (`features/search/api/*`) : suggestions sans terme, résultat principal,
 * vidéos, personnes/artistes et studios. Chaque requête est capturée avec son
 * URL complète pour vérifier les paramètres exacts.
 */
import { delay, http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import {
	artistsResponse,
	emptySearchResponse,
	peopleResponse,
	searchItemsResponse,
	studiosResponse,
	suggestionsResponse,
	videosResponse
} from '../fixtures/api';
import { JELLYFIN_ORIGIN, server } from './msw';

export interface SearchCapture {
	readonly urls: URL[];
	readonly aborted: string[];
}

export interface SearchHandlersOptions {
	readonly suggestions?: unknown;
	readonly main?: (term: string) => unknown;
	readonly mainDelayMs?: (term: string) => number;
	readonly persons?: unknown;
	readonly personsDelayMs?: number;
	readonly studios?: unknown;
	readonly videos?: unknown;
}

export interface SearchClientOptions {
	/**
	 * Terme pour lequel le transport ignore l'annulation : reproduit une
	 * réponse obsolète réellement reçue, que le store doit jeter.
	 */
	readonly ignoreAbortFor?: string;
	/** Reçoit les `AbortSignal` passés à chaque appel, pour vérifier l'annulation. */
	readonly signals?: AbortSignal[];
}

export function createSearchClient(
	overrides: SearchClientOptions = {}
): ReturnType<typeof createJellyfinApiClient> {
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'search-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});

	const term = overrides.ignoreAbortFor;
	const signals = overrides.signals;

	function record(options: { signal?: AbortSignal } | undefined): void {
		if (signals && options?.signal) signals.push(options.signal);
	}

	return {
		...client,
		getItems: (params, options) => {
			record(options);
			return params?.searchTerm === term && term
				? client.getItems(params, { signal: undefined })
				: client.getItems(params, options);
		},
		getPersons: (params, options) => {
			record(options);
			return params?.searchTerm === term && term
				? client.getPersons(params, { signal: undefined })
				: client.getPersons(params, options);
		},
		getStudios: (params, options) => {
			record(options);
			return params?.searchTerm === term && term
				? client.getStudios(params, { signal: undefined })
				: client.getStudios(params, options);
		}
	};
}

export function installSearchHandlers(
	capture: SearchCapture,
	options: SearchHandlersOptions = {}
): void {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items`, async ({ request }) => {
			const url = new URL(request.url);
			capture.urls.push(url);

			const term = url.searchParams.get('searchTerm');
			if (!term) return HttpResponse.json(options.suggestions ?? suggestionsResponse);

			request.signal?.addEventListener('abort', () => capture.aborted.push(term));

			if (url.searchParams.getAll('mediaTypes').join(',').includes('Video')) {
				return HttpResponse.json(options.videos ?? videosResponse);
			}

			const wait = options.mainDelayMs?.(term) ?? 0;
			if (wait > 0) await delay(wait);

			return HttpResponse.json(options.main?.(term) ?? searchItemsResponse);
		}),
		http.get(`${JELLYFIN_ORIGIN}/Persons`, async ({ request }) => {
			const url = new URL(request.url);
			capture.urls.push(url);

			if (options.personsDelayMs) await delay(options.personsDelayMs);

			const artists = url.searchParams.getAll('personTypes').join(',').length > 0;
			return HttpResponse.json(options.persons ?? (artists ? artistsResponse : peopleResponse));
		}),
		http.get(`${JELLYFIN_ORIGIN}/Studios`, async ({ request }) => {
			capture.urls.push(new URL(request.url));
			return HttpResponse.json(options.studios ?? studiosResponse);
		})
	);
}

/** Requêtes portant un terme de recherche (hors suggestions). */
export function searchRequests(capture: SearchCapture): URL[] {
	return capture.urls.filter((url) => url.searchParams.get('searchTerm') !== null);
}

export function emptyCapture(): SearchCapture {
	return { urls: [], aborted: [] };
}

export { emptySearchResponse };
