import { fireEvent, render, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';
import { http, HttpResponse } from 'msw';

import { writeCredentials } from '#lib/connection/index.js';
import {
	createSessionStore,
	setSessionStore
} from '#lib/session/session.svelte.js';
import ShellHarness from '../fixtures/ShellHarness.svelte';
import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ANIME_ID = '11111111111111111111111111111111';
const COLLECTIONS_ID = '22222222222222222222222222222222';
const FILMS_ID = '33333333333333333333333333333333';
const GAMEPLAY_ID = '44444444444444444444444444444444';
const MUSIC_ID = '55555555555555555555555555555555';
const SERIES_ID = '66666666666666666666666666666666';
const VERTICAL_ID = '77777777777777777777777777777777';

const CUSTOM_VIEWS = [
	{ Id: ANIME_ID, Name: 'Anime', Type: 'CollectionFolder', CollectionType: 'tvshows' },
	{
		Id: COLLECTIONS_ID,
		Name: 'Collections',
		Type: 'CollectionFolder',
		CollectionType: 'boxsets'
	},
	{ Id: FILMS_ID, Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies' },
	{ Id: GAMEPLAY_ID, Name: 'Gameplay', Type: 'CollectionFolder' },
	{ Id: MUSIC_ID, Name: 'Music', Type: 'CollectionFolder', CollectionType: 'music' },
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

const EXPECTED_LABELS = [
	'Accueil',
	'Anime',
	'Collections',
	'Films',
	'Gameplay',
	'Music',
	'Séries TV',
	'Vertical Shows',
	'Rechercher'
];

async function signedInSession() {
	const storage = memoryStorage();
	writeCredentials(
		{
			Servers: [
				{
					Id: DEMO_SERVER_ID,
					Name: 'guinness',
					ManualAddress: JELLYFIN_ORIGIN,
					LastConnectionMode: 2,
					DateLastAccessed: 1,
					AccessToken: 'nav-token',
					UserId: DEMO_USER_ID
				}
			]
		},
		storage
	);

	const session = createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
	await session.restore();
	setSessionStore(session);
	return session;
}

function customUserViews() {
	server.use(
		http.get(`${JELLYFIN_ORIGIN}/UserViews`, ({ request }) => {
			expect(new URL(request.url).searchParams.get('userId')).toBe(DEMO_USER_ID);
			return HttpResponse.json({
				Items: CUSTOM_VIEWS,
				TotalRecordCount: CUSTOM_VIEWS.length,
				StartIndex: 0
			});
		})
	);
}

afterEach(() => {
	setSessionStore(null);
	window.location.hash = '';
});

describe('AppShell — bibliothèques personnalisées', () => {
	it('utilise les noms custom du serveur dans le header connecté', async () => {
		customUserViews();
		const session = await signedInSession();
		const view = render(ShellHarness, {
			props: { layout: 'desktop', connection: session.connection }
		});

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		await within(nav).findByRole('link', { name: 'Anime' });

		const links = within(nav).getAllByRole('link');
		expect(links.map((link) => link.textContent?.trim())).toEqual(EXPECTED_LABELS);
		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'#/home',
			`#/tv?topParentId=${ANIME_ID}&collectionType=tvshows`,
			`#/boxsets?topParentId=${COLLECTIONS_ID}&collectionType=boxsets`,
			`#/movies?topParentId=${FILMS_ID}&collectionType=movies`,
			`#/mixed?topParentId=${GAMEPLAY_ID}&collectionType=mixed`,
			`#/music?topParentId=${MUSIC_ID}&collectionType=music`,
			`#/tv?topParentId=${SERIES_ID}&collectionType=tvshows`,
			`#/homevideos?topParentId=${VERTICAL_ID}`,
			'#/search'
		]);
	});

	it('rend les mêmes entrées et le même actif dans le drawer mobile', async () => {
		window.location.hash = `#/tv?topParentId=${SERIES_ID}&collectionType=tvshows`;
		customUserViews();
		const session = await signedInSession();
		const view = render(ShellHarness, {
			props: { layout: 'mobile', connection: session.connection }
		});

		await fireEvent.click(view.getByRole('button', { name: /ouvrir le menu/i }));
		const dialog = view.getByRole('dialog', { name: /menu principal/i });
		const nav = within(dialog).getByRole('navigation', { name: /navigation principale/i });
		await within(nav).findByRole('link', { name: 'Anime' });

		const links = within(nav).getAllByRole('link');
		expect(links.map((link) => link.textContent?.trim())).toEqual(EXPECTED_LABELS);
		expect(within(nav).getByRole('link', { name: 'Séries TV' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		expect(within(nav).getByRole('link', { name: 'Anime' })).not.toHaveAttribute('aria-current');
	});

	it('garde le repli générique si /UserViews échoue', async () => {
		server.use(
			http.get(
				`${JELLYFIN_ORIGIN}/UserViews`,
				() => new HttpResponse(null, { status: 500 })
			)
		);
		const session = await signedInSession();
		const view = render(ShellHarness, {
			props: { layout: 'desktop', connection: session.connection }
		});

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		expect(
			within(nav)
				.getAllByRole('link')
				.map((link) => link.textContent?.trim())
		).toEqual(['Accueil', 'Films', 'Séries', 'Musiques', 'Rechercher']);
	});

	it('conserve les entrées génériques sans session connectée', () => {
		const view = render(ShellHarness, { props: { layout: 'desktop' } });

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		expect(
			within(nav)
				.getAllByRole('link')
				.map((link) => link.textContent?.trim())
		).toEqual(['Accueil', 'Films', 'Séries', 'Musiques', 'Rechercher']);
	});
});
