/**
 * Serveur MSW v2 partagé par tous les tests qui parlent à l'API Jellyfin.
 *
 * - `onUnhandledRequest: 'error'` : un appel non déclaré **échoue** le test au
 *   lieu de partir sur le réseau réel (garde « pas de réseau »).
 * - Les handlers par défaut servent les fixtures de `tests/fixtures/api/`.
 * - `afterEach` remet les handlers par défaut : un `server.use(...)` local ne
 *   fuit jamais vers le test suivant, donc aucun test ne dépend de l'ordre.
 *
 * Appeler `setupJellyfinApi()` une fois en haut du fichier de test ; ne pas
 * appeler `server.listen()` soi-même.
 */
import { afterAll, afterEach, beforeAll } from 'bun:test';
import { http, HttpResponse, type RequestHandler } from 'msw';
import { setupServer } from 'msw/node';
import {
	itemsResponse,
	librariesResponse,
	playbackInfoResponse,
	publicSystemInfoResponse,
	userResponse
} from '../fixtures/api';
import type {
	BaseItemDtoQueryResult,
	PlaybackInfoResponse,
	PublicSystemInfo,
	UserDto
} from '@jellyfin/sdk/lib/generated-client/models';

/** Origine factice : aucune requête ne doit sortir de la machine. */
export const JELLYFIN_ORIGIN = 'http://jellyfin.test';

/**
 * Handlers déclaratifs. Chaque fabrique accepte un corps de remplacement typé,
 * pour un cas d'erreur ou une variante locale :
 *
 * ```ts
 * server.use(jellyfinHandlers.items({ Items: [], TotalRecordCount: 0 }));
 * ```
 */
export const jellyfinHandlers = {
	/** `GET /Users/Me` */
	currentUser(response: UserDto = userResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => HttpResponse.json(response));
	},

	/** `GET /Users/{userId}/Items` */
	items(response: BaseItemDtoQueryResult = itemsResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Users/:userId/Items`, () => HttpResponse.json(response));
	},

	/** `GET /Users/{userId}/Views` */
	libraries(response: BaseItemDtoQueryResult = librariesResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Users/:userId/Views`, () => HttpResponse.json(response));
	},

	/** `POST /Items/{itemId}/PlaybackInfo` */
	playbackInfo(response: PlaybackInfoResponse = playbackInfoResponse): RequestHandler {
		return http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, () =>
			HttpResponse.json(response)
		);
	},

	/** `GET /System/Info/Public` (validation de serveur, sans jeton). */
	publicSystemInfo(
		response: PublicSystemInfo = publicSystemInfoResponse,
		origin: string = JELLYFIN_ORIGIN
	): RequestHandler {
		return http.get(`${origin}/System/Info/Public`, () => HttpResponse.json(response));
	}
};

/** Jeu de handlers actif tant qu'un test n'appelle pas `server.use(...)`. */
export const defaultHandlers: RequestHandler[] = [
	jellyfinHandlers.currentUser(),
	jellyfinHandlers.items(),
	jellyfinHandlers.libraries(),
	jellyfinHandlers.playbackInfo(),
	jellyfinHandlers.publicSystemInfo()
];

/** Serveur partagé ; démarré/arrêté par `setupJellyfinApi()`. */
export const server = setupServer(...defaultHandlers);

/**
 * Démarre le serveur pour le fichier de test courant. **À appeler une fois en
 * haut de chaque fichier** qui importe l'API :
 *
 * ```ts
 * import { setupJellyfinApi } from '../helpers/msw';
 * setupJellyfinApi();
 * ```
 *
 * Les hooks sont enregistrés par fichier : sous Bun, le module n'est évalué
 * qu'une fois par processus, donc des hooks posés à l'import ne s'appliqueraient
 * qu'au premier fichier.
 */
export function setupJellyfinApi(): void {
	beforeAll(() => {
		server.listen({ onUnhandledRequest: 'error' });
	});

	afterEach(() => {
		server.resetHandlers();
	});

	afterAll(() => {
		server.close();
	});
}
