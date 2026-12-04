import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type ApiTraceEntry } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ITEM_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'metadata-token',
		deviceInfo: { id: 'metadata-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — éditeur de métadonnées', () => {
	it('getMetadataEditorInfo lit les options de l’éditeur', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/MetadataEditor`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					ContentType: 'movies',
					ContentTypeOptions: [{ Name: 'Films', Value: 'movies' }],
					Cultures: [{ TwoLetterISOLanguageName: 'fr', DisplayName: 'Français' }],
					Countries: [{ TwoLetterISORegionName: 'BE', DisplayName: 'Belgique' }],
					ParentalRatingOptions: [{ Name: '12' }],
					ExternalIdInfos: [{ Key: 'Imdb', Name: 'IMDb', Type: 'Movie' }]
				});
			})
		);

		const { client, traces } = createHarness();
		const info = await client.getMetadataEditorInfo(ITEM_ID);

		expect(new URL(requestedUrl).pathname).toBe(`/Items/${ITEM_ID}/MetadataEditor`);
		expect(info.ContentType).toBe('movies');
		expect(info.ExternalIdInfos?.[0]?.Key).toBe('Imdb');
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}/MetadataEditor`);
	});

	it('updateItem envoie le DTO complet en POST sur /Items/{id}', async () => {
		let body: unknown;
		let method = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}`, async ({ request }) => {
				method = request.method;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.updateItem(ITEM_ID, {
			Id: ITEM_ID,
			Name: 'Nouveau titre',
			Overview: 'Résumé',
			Genres: ['Drame'],
			LockedFields: [],
			ProviderIds: { Imdb: 'tt1234567' }
		});

		expect(method).toBe('POST');
		expect(body).toMatchObject({
			Id: ITEM_ID,
			Name: 'Nouveau titre',
			Overview: 'Résumé',
			Genres: ['Drame'],
			ProviderIds: { Imdb: 'tt1234567' }
		});
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}`);
	});

	it('updateItemContentType change le type de contenu quand il diffère', async () => {
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/ContentType`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.updateItemContentType(ITEM_ID, 'tvshows');

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Items/${ITEM_ID}/ContentType`);
		expect(url.searchParams.get('contentType')).toBe('tvshows');
	});

	it('refreshItem transmet les modes de rafraîchissement demandés', async () => {
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Refresh`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.refreshItem(ITEM_ID, {
			metadataRefreshMode: 'None',
			imageRefreshMode: 'FullRefresh'
		});

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Items/${ITEM_ID}/Refresh`);
		expect(url.searchParams.get('metadataRefreshMode')).toBe('None');
		expect(url.searchParams.get('imageRefreshMode')).toBe('FullRefresh');
	});
});

describe('client API — images d’un élément', () => {
	it('getItemImageInfos rend la liste des images existantes', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images`, () =>
				HttpResponse.json([
					{ ImageType: 'Primary', ImageIndex: 0, Width: 680, Height: 1000 },
					{ ImageType: 'Backdrop', ImageIndex: 0, Width: 1920, Height: 1080 }
				])
			)
		);

		const { client, traces } = createHarness();
		const infos = await client.getItemImageInfos(ITEM_ID);

		expect(infos.map((info) => info.ImageType)).toEqual(['Primary', 'Backdrop']);
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}/Images`);
	});

	it('deleteItemImage cible l’index quand il est fourni', async () => {
		const urls: string[] = [];
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/:type`, ({ request }) => {
				urls.push(new URL(request.url).pathname);
				return new HttpResponse(null, { status: 204 });
			}),
			http.delete(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/:type/:index`, ({ request }) => {
				urls.push(new URL(request.url).pathname);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.deleteItemImage(ITEM_ID, 'Primary');
		await client.deleteItemImage(ITEM_ID, 'Backdrop', 1);

		expect(urls).toEqual([
			`/Items/${ITEM_ID}/Images/Primary`,
			`/Items/${ITEM_ID}/Images/Backdrop/1`
		]);
	});

	it('updateItemImageIndex réordonne les backdrops', async () => {
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/Backdrop/1/Index`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.updateItemImageIndex(ITEM_ID, 'Backdrop', 1, 0);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Items/${ITEM_ID}/Images/Backdrop/1/Index`);
		expect(url.searchParams.get('newIndex')).toBe('0');
	});

	it('uploadItemImage poste le fichier en image/*', async () => {
		let method = '';
		let contentType = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/Images/Primary`, ({ request }) => {
				method = request.method;
				contentType = request.headers.get('content-type') ?? '';
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.uploadItemImage(ITEM_ID, 'Primary', new Blob(['image'], { type: 'image/png' }));

		expect(method).toBe('POST');
		expect(contentType).toContain('image/');
	});
});

describe('client API — images distantes', () => {
	it('getRemoteImageProviders liste les fournisseurs', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Providers`, () =>
				HttpResponse.json([{ Name: 'TheMovieDb', SupportedImages: [] }])
			)
		);

		const { client } = createHarness();
		const providers = await client.getRemoteImageProviders(ITEM_ID);

		expect(providers[0]?.Name).toBe('TheMovieDb');
	});

	it('getAvailableRemoteImages transmet type, pagination, langue et fournisseur', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					Images: [{ ProviderName: 'TheMovieDb', Url: 'https://image/1.jpg', Type: 'Primary' }],
					TotalRecordCount: 1,
					Providers: ['TheMovieDb']
				});
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getAvailableRemoteImages(ITEM_ID, {
			type: 'Primary',
			startIndex: 30,
			limit: 30,
			providerName: 'TheMovieDb',
			includeAllLanguages: true
		});

		const url = new URL(requestedUrl);
		expect(url.searchParams.get('type')).toBe('Primary');
		expect(url.searchParams.get('startIndex')).toBe('30');
		expect(url.searchParams.get('limit')).toBe('30');
		expect(url.searchParams.get('providerName')).toBe('TheMovieDb');
		expect(url.searchParams.get('includeAllLanguages')).toBe('true');
		expect(result.TotalRecordCount).toBe(1);
		expect(traces.at(-1)?.path).toBe(`/Items/${ITEM_ID}/RemoteImages`);
	});

	it('downloadRemoteImage demande le téléchargement de l’URL choisie', async () => {
		let requestedUrl = '';
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/${ITEM_ID}/RemoteImages/Download`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.downloadRemoteImage(ITEM_ID, 'Primary', 'https://image/1.jpg');

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Items/${ITEM_ID}/RemoteImages/Download`);
		expect(url.searchParams.get('type')).toBe('Primary');
		expect(url.searchParams.get('imageUrl')).toBe('https://image/1.jpg');
	});
});

describe('client API — identification', () => {
	it('remoteSearch interroge la route du type d’élément avec le nom et l’année', async () => {
		let requestedUrl = '';
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/RemoteSearch/Movie`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return HttpResponse.json([
					{ Name: 'Le Film', ProductionYear: 2020, SearchProviderName: 'Tmdb' }
				]);
			})
		);

		const { client, traces } = createHarness();
		const results = await client.remoteSearch('Movie', {
			ItemId: ITEM_ID,
			SearchInfo: { Name: 'Le Film', Year: 2020, ProviderIds: { Imdb: 'tt1' } }
		});

		expect(new URL(requestedUrl).pathname).toBe('/Items/RemoteSearch/Movie');
		expect(body).toMatchObject({
			ItemId: ITEM_ID,
			SearchInfo: { Name: 'Le Film', Year: 2020, ProviderIds: { Imdb: 'tt1' } }
		});
		expect(results[0]?.Name).toBe('Le Film');
		expect(traces.at(-1)?.path).toBe('/Items/RemoteSearch/Movie');
	});

	it('remoteSearch refuse un type sans route de recherche', () => {
		const { client } = createHarness();
		expect(() => client.remoteSearch('Episode', { SearchInfo: { Name: 'x' } })).toThrow();
	});

	it('applySearchCriteria applique le résultat avec le remplacement des images', async () => {
		let requestedUrl = '';
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/RemoteSearch/Apply/${ITEM_ID}`, async ({ request }) => {
				requestedUrl = request.url;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.applySearchCriteria(
			ITEM_ID,
			{ Name: 'Le Film', SearchProviderName: 'Tmdb' },
			true
		);

		const url = new URL(requestedUrl);
		expect(url.pathname).toBe(`/Items/RemoteSearch/Apply/${ITEM_ID}`);
		expect(url.searchParams.get('replaceAllImages')).toBe('true');
		expect(body).toMatchObject({ Name: 'Le Film', SearchProviderName: 'Tmdb' });
	});
});
