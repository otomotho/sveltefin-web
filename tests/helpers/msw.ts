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
	artistsResponse,
	itemsResponse,
	latestForView,
	librariesResponse,
	nextUpResponse,
	peopleResponse,
	playbackInfoResponse,
	publicSystemInfoResponse,
	resumeAudioResponse,
	resumeBookResponse,
	resumeResponse,
	studiosResponse,
	userResponse
} from '../fixtures/api';
import { resetDetailsPrefetch } from '../../src/lib/details/prefetch.js';
import type {
	BaseItemDto,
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

	/**
	 * `GET /Items?includeItemTypes=BoxSet` — liste des collections du menu
	 * « Ajouter à une collection ». Par défaut vide : les écrans qui n'ont pas
	 * besoin du menu n'ont donc aucune requête non déclarée.
	 */
	collections(
		response: BaseItemDtoQueryResult = { Items: [], TotalRecordCount: 0, StartIndex: 0 }
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Items`, ({ request }) => {
			const types = new URL(request.url).searchParams.getAll('includeItemTypes').join(',');
			if (!types.includes('BoxSet')) return undefined;
			return HttpResponse.json(response);
		});
	},

	/** `GET /Users/{userId}/Views` (alias historique servi par le serveur). */
	libraries(response: BaseItemDtoQueryResult = librariesResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Users/:userId/Views`, () => HttpResponse.json(response));
	},

	/** `GET /UserViews?userId=…` — chemin émis par le SDK (`getUserViews`). */
	userViews(response: BaseItemDtoQueryResult = librariesResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/UserViews`, () => HttpResponse.json(response));
	},

	/**
	 * `GET /UserItems/Resume` — reprise de lecture par type de média.
	 * Le handler par défaut rend les reprises vidéo et des listes vides pour
	 * l'audio et les livres, comme la médiathèque de fixtures.
	 */
	resume(response?: BaseItemDtoQueryResult): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, ({ request }) => {
			if (response) return HttpResponse.json(response);

			const mediaTypes = new URL(request.url).searchParams.getAll('mediaTypes').join(',');
			if (mediaTypes.includes('Audio')) return HttpResponse.json(resumeAudioResponse);
			if (mediaTypes.includes('Book')) return HttpResponse.json(resumeBookResponse);

			return HttpResponse.json(resumeResponse);
		});
	},

	/** `GET /Shows/NextUp`. */
	nextUp(response: BaseItemDtoQueryResult = nextUpResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () => HttpResponse.json(response));
	},

	/** `GET /Items/Latest?parentId=…` — tableau nu, pas d'enveloppe `Items`. */
	latest(response?: BaseItemDto[] | ((parentId: string | null) => BaseItemDto[])): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, ({ request }) => {
			const parentId = new URL(request.url).searchParams.get('parentId');
			if (typeof response === 'function') return HttpResponse.json(response(parentId));
			return HttpResponse.json(response ?? latestForView(parentId));
		});
	},

	/** `POST /Items/{itemId}/PlaybackInfo` */
	playbackInfo(response: PlaybackInfoResponse = playbackInfoResponse): RequestHandler {
		return http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, () =>
			HttpResponse.json(response)
		);
	},

	/**
	 * `GET /Persons` — personnes et artistes de la recherche.
	 * Les deux appels de la référence passent par ce même chemin, distingués par
	 * `personTypes` (artistes) ou `excludePersonTypes` (autres personnes).
	 */
	persons(response?: BaseItemDtoQueryResult): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Persons`, ({ request }) => {
			const url = new URL(request.url);
			const artists = url.searchParams.getAll('personTypes').join(',').includes('Artist');
			return HttpResponse.json(response ?? (artists ? artistsResponse : peopleResponse));
		});
	},

	/** `GET /Studios` — studios de la recherche. */
	studios(response: BaseItemDtoQueryResult = studiosResponse): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Studios`, () => HttpResponse.json(response));
	},

	/** `GET /Items/Filters` — filtres legacy (genres, tags, notes, années). */
	queryFiltersLegacy(
		response: {
			Genres?: string[];
			Tags?: string[];
			OfficialRatings?: string[];
			Years?: number[];
		} = { Genres: [], Tags: [], OfficialRatings: [], Years: [] }
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Items/Filters`, () => HttpResponse.json(response));
	},

	/** `GET /Items/Filters2` — filtres modernes (langues audio/sous-titres). */
	queryFilters(
		response: {
			Genres?: { Id?: string; Name?: string }[];
			Tags?: string[];
			AudioLanguages?: { Name?: string; Value?: string }[];
			SubtitleLanguages?: { Name?: string; Value?: string }[];
		} = { AudioLanguages: [], SubtitleLanguages: [] }
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Items/Filters2`, () => HttpResponse.json(response));
	},

	/** `GET /System/Info/Public` (validation de serveur, sans jeton). */
	publicSystemInfo(
		response: PublicSystemInfo = publicSystemInfoResponse,
		origin: string = JELLYFIN_ORIGIN
	): RequestHandler {
		return http.get(`${origin}/System/Info/Public`, () => HttpResponse.json(response));
	},

	/** `GET /Branding/Configuration` — image de marque lue par la connexion. */
	brandingOptions(
		response: {
			LoginDisclaimer?: string;
			CustomCss?: string;
			SplashscreenEnabled?: boolean;
		} = { LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false }
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () => HttpResponse.json(response));
	},

	/**
	 * `GET /Playlists/{id}/Users/{userId}` — permissions de l'éditeur.
	 * Modifiable par défaut : les pages détails d'une playlist affichent leurs
	 * actions d'édition sans handler local.
	 */
	playlistUser(
		response: { UserId?: string; CanEdit?: boolean } = { CanEdit: true }
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Playlists/:playlistId/Users/:userId`, () =>
			HttpResponse.json(response)
		);
	},

	/** `GET /Playlists/{id}` — visibilité publique lue par l'éditeur. */
	playlistDetails(
		response: { OpenAccess?: boolean; Shares?: unknown[]; ItemIds?: string[] } = {
			OpenAccess: false,
			Shares: [],
			ItemIds: []
		}
	): RequestHandler {
		return http.get(`${JELLYFIN_ORIGIN}/Playlists/:playlistId`, () => HttpResponse.json(response));
	}
};

/** Jeu de handlers actif tant qu'un test n'appelle pas `server.use(...)`. */
export const defaultHandlers: RequestHandler[] = [
	jellyfinHandlers.currentUser(),
	jellyfinHandlers.items(),
	jellyfinHandlers.collections(),
	jellyfinHandlers.libraries(),
	jellyfinHandlers.userViews(),
	jellyfinHandlers.resume(),
	jellyfinHandlers.nextUp(),
	jellyfinHandlers.latest(),
	jellyfinHandlers.playbackInfo(),
	jellyfinHandlers.publicSystemInfo(),
	jellyfinHandlers.brandingOptions(),
	jellyfinHandlers.persons(),
	jellyfinHandlers.studios(),
	jellyfinHandlers.queryFiltersLegacy(),
	jellyfinHandlers.queryFilters(),
	jellyfinHandlers.playlistUser(),
	jellyfinHandlers.playlistDetails(),
	// `config.json` local (plugins internes, serveurs) : vide dans les tests pour
	// que la page détails n'aille jamais sur le réseau réel.
	http.get('*/config.json', () => HttpResponse.json({}))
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
		// Les préchargements de fiche sont un cache de module : une entrée qui
		// survit à son test ferait consommer la fixture du test précédent.
		resetDetailsPrefetch();
	});

	afterAll(() => {
		server.close();
	});
}
