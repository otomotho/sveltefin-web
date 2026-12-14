import { describe, expect, it } from 'bun:test';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import { NAV_ITEMS, type NavItem } from '#lib/layout/nav.js';
import { NavStore } from '#lib/layout/nav-store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

const ANIME_ID = '11111111111111111111111111111111';
const COLLECTIONS_ID = '22222222222222222222222222222222';
const FILMS_ID = '33333333333333333333333333333333';
const GAMEPLAY_ID = '44444444444444444444444444444444';
const MUSIC_ID = '55555555555555555555555555555555';
const SERIES_ID = '66666666666666666666666666666666';
const VERTICAL_ID = '77777777777777777777777777777777';

const CUSTOM_VIEWS = [
	{
		Id: ANIME_ID,
		Name: 'Anime',
		Type: 'CollectionFolder',
		CollectionType: 'tvshows'
	},
	{
		Id: COLLECTIONS_ID,
		Name: 'Collections',
		Type: 'CollectionFolder',
		CollectionType: 'boxsets'
	},
	{
		Id: FILMS_ID,
		Name: 'Films',
		Type: 'CollectionFolder',
		CollectionType: 'movies'
	},
	{
		Id: GAMEPLAY_ID,
		Name: 'Gameplay',
		Type: 'CollectionFolder'
	},
	{
		Id: MUSIC_ID,
		Name: 'Music',
		Type: 'CollectionFolder',
		CollectionType: 'music'
	},
	{
		Id: SERIES_ID,
		Name: 'Séries TV',
		Type: 'CollectionFolder',
		CollectionType: 'tvshows'
	},
	{
		Id: VERTICAL_ID,
		Name: 'Vertical Shows',
		Type: 'CollectionFolder',
		CollectionType: 'homevideos'
	}
] satisfies BaseItemDto[];

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'nav-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function labels(items: readonly NavItem[]): Array<string | undefined> {
	return items.map((item) => item.label ?? item.labelKey);
}

describe('store de navigation — bibliothèques', () => {
	it('charge /UserViews avec l’utilisateur courant et expose les libellés custom', async () => {
		const urls: URL[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, ({ request }) => {
				urls.push(new URL(request.url));
				return HttpResponse.json({
					Items: CUSTOM_VIEWS,
					TotalRecordCount: CUSTOM_VIEWS.length,
					StartIndex: 0
				});
			})
		);

		const store = new NavStore();
		expect(labels(store.items)).toEqual(['Home', 'Movies', 'Shows', 'TabMusic', 'Search']);

		const api = client();
		expect(store.configure(api, USER_ID)).toBe(true);
		expect(store.configure(api, USER_ID)).toBe(false);
		await store.load();

		expect(urls).toHaveLength(1);
		expect(urls[0]?.searchParams.get('userId')).toBe(USER_ID);
		expect(store.status).toBe('ready');
		expect(labels(store.items)).toEqual([
			'Home',
			'Anime',
			'Collections',
			'Films',
			'Gameplay',
			'Music',
			'Séries TV',
			'Vertical Shows',
			'Search'
		]);
	});

	it('garde le repli générique pendant le chargement', async () => {
		let release = () => {};
		const waiting = new Promise<void>((resolve) => {
			release = resolve;
		});

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, async () => {
				await waiting;
				return HttpResponse.json({ Items: CUSTOM_VIEWS, TotalRecordCount: CUSTOM_VIEWS.length });
			})
		);

		const store = new NavStore();
		store.configure(client(), USER_ID);
		const pending = store.load();

		expect(store.status).toBe('loading');
		expect(store.items).toEqual(NAV_ITEMS);

		release();
		await pending;
		expect(store.status).toBe('ready');
	});

	it('retombe sur les entrées génériques si /UserViews échoue', async () => {
		server.use(
			http.get(
				`${JELLYFIN_ORIGIN}/UserViews`,
				() => new HttpResponse(null, { status: 500 })
			)
		);

		const store = new NavStore();
		store.configure(client(), USER_ID);
		await store.load();

		expect(store.status).toBe('error');
		expect(store.items).toEqual(NAV_ITEMS);
	});

	it('garde Home et Search si le serveur ne renvoie aucune bibliothèque', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);

		const store = new NavStore();
		store.configure(client(), USER_ID);
		await store.load();

		expect(store.status).toBe('ready');
		expect(labels(store.items)).toEqual(['Home', 'Search']);
	});

	it('revient au repli générique quand la session est effacée', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, () =>
				HttpResponse.json({ Items: CUSTOM_VIEWS, TotalRecordCount: CUSTOM_VIEWS.length })
			)
		);

		const store = new NavStore();
		store.configure(client(), USER_ID);
		await store.load();
		expect(labels(store.items)).toContain('Anime');

		expect(store.configure(null, null)).toBe(true);
		expect(store.items).toEqual(NAV_ITEMS);
		expect(store.status).toBe('idle');
	});
});
