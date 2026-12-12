import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import HomePage from '../../src/lib/home/HomePage.svelte';
import { createPrefsStore, homeSectionPref } from '../../src/lib/prefs/index.js';
import { latestForView, resumeResponse } from '../fixtures/api';
import { memoryStorage } from '../helpers/memory-storage';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function prefs(overrides: Record<string, string> = {}) {
	const store = createPrefsStore({ storage: memoryStorage(), userId: USER_ID });
	for (const [index, value] of Object.entries(overrides)) {
		store.set(homeSectionPref(Number(index)), value);
	}
	return store;
}

function onlySections(...types: string[]) {
	const overrides: Record<string, string> = {};
	for (let index = 0; index < 10; index += 1) {
		overrides[String(index)] = types[index] ?? 'none';
	}
	return overrides;
}

function client() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'home-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

describe('page d’accueil', () => {
	it('rend les sections dans l’ordre de la référence', async () => {
		const view = await renderWithProviders(HomePage, {
			props: { client: client(), userId: USER_ID, prefs: prefs(), layout: 'desktop' }
		});

		// Le billboard ouvre la page : l'item mis en avant est un titre de section.
		const headings = await view.findAllByRole('heading', { level: 2 });
		// Les titres de sections portent un lien « tout voir » (chevron décoratif) :
		// on compare le libellé, pas la décoration.
		expect(
			headings.map((heading) =>
				(heading.textContent ?? '').replace('›', '').replace(/\s+/g, ' ').trim()
			)
		).toEqual([
			'The Matrix',
			'Mes médias',
			'Continuer de regarder',
			'À suivre',
			'Films, ajouts récents',
			'Séries, ajouts récents',
			'Musique, ajouts récents'
		]);
	});

	it('masque les sections vides une fois chargées', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			),
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);

		const view = await renderWithProviders(HomePage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: prefs(onlySections('smalllibrarytiles', 'resume', 'nextup', 'latestmedia')),
				layout: 'desktop'
			}
		});

		await view.findByRole('heading', { level: 2, name: 'Mes médias' });

		expect(view.queryByRole('heading', { level: 2, name: 'Continuer de regarder' })).toBeNull();
		expect(view.queryByRole('heading', { level: 2, name: 'À suivre' })).toBeNull();
	});

	it('relie chaque tuile de bibliothèque à sa vue (pas à la fiche du dossier)', async () => {
		const view = await renderWithProviders(HomePage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: prefs(onlySections('smalllibrarytiles')),
				layout: 'desktop'
			}
		});

		const cards = await view.findAllByTestId('home-card');
		expect(cards.length).toBe(3);

		const hrefs = cards.map((card) => card.getAttribute('href'));
		expect(hrefs).toEqual([
			'#/movies?topParentId=11111111111111111111111111111111&collectionType=movies',
			'#/tv?topParentId=22222222222222222222222222222222&collectionType=tvshows',
			'#/music?topParentId=33333333333333333333333333333333&collectionType=music'
		]);
	});

	it('affiche progression, titre, année et état vu', async () => {
		const view = await renderWithProviders(HomePage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: prefs(onlySections('resume')),
				layout: 'desktop'
			}
		});

		const card = await view.findByRole('link', { name: /the matrix/i });
		expect(card).toHaveAttribute('href', '#/details?id=7a6b5c4d3e2f10908172a3b4c5d6e7f8');
		expect(card.textContent).toContain('1999');
		expect(card.textContent).toContain('41%');
		expect(card.querySelector('progress')).not.toBeNull();
	});

	it('isole l’erreur d’une section et garde les autres visibles', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Shows/NextUp`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const view = await renderWithProviders(HomePage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: prefs(onlySections('smalllibrarytiles', 'resume', 'nextup')),
				layout: 'desktop'
			}
		});

		const alert = await view.findByRole('alert');
		expect(alert.textContent).toMatch(/serveur a signalé une erreur/i);
		expect(view.getByRole('heading', { level: 2, name: 'Mes médias' })).toBeInTheDocument();
		expect(
			view.getByRole('heading', { level: 2, name: 'Continuer de regarder' })
		).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 2, name: 'À suivre' })).toBeInTheDocument();
		expect(view.getByRole('button', { name: /réessayer/i })).toBeInTheDocument();
	});

	it('réserve la géométrie des cartes avec un squelette pendant le chargement', async () => {
		const gate = { release: () => {} };
		const waiting = new Promise<void>((resolve) => {
			gate.release = resolve;
		});

		server.use(
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, async () => {
				await waiting;
				return HttpResponse.json({
					Items: [
						{
							Id: '11111111111111111111111111111111',
							Name: 'Films',
							CollectionType: 'movies',
							Type: 'CollectionFolder'
						}
					],
					TotalRecordCount: 1,
					StartIndex: 0
				});
			}),
			http.get(`${JELLYFIN_ORIGIN}/Items/Latest`, () =>
				HttpResponse.json(latestForView('11111111111111111111111111111111'))
			),
			http.get(`${JELLYFIN_ORIGIN}/UserItems/Resume`, () => HttpResponse.json(resumeResponse))
		);

		const view = await renderWithProviders(HomePage, {
			props: {
				client: client(),
				userId: USER_ID,
				prefs: prefs(onlySections('smalllibrarytiles', 'resume')),
				layout: 'desktop'
			}
		});

		expect(await view.findAllByTestId('home-skeleton-card')).not.toHaveLength(0);

		gate.release();
		await view.findByRole('heading', { level: 2, name: 'Mes médias' });
		expect(view.queryAllByTestId('home-skeleton-card')).toHaveLength(0);
	});
});
