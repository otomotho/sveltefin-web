import { fireEvent, render, within } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import NavLinks from '#lib/layout/NavLinks.svelte';
import { buildNavItems } from '#lib/layout/nav.js';

const ANIME_ID = '11111111111111111111111111111111';
const FILMS_ID = '33333333333333333333333333333333';
const SERIES_ID = '66666666666666666666666666666666';

const VIEWS = [
	{ Id: ANIME_ID, Name: 'Anime', Type: 'CollectionFolder', CollectionType: 'tvshows' },
	{ Id: FILMS_ID, Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies' },
	{ Id: SERIES_ID, Name: 'Séries TV', Type: 'CollectionFolder', CollectionType: 'tvshows' }
] satisfies BaseItemDto[];

const EXPECTED_LABELS = ['Accueil', 'Anime', 'Films', 'Séries TV', 'Rechercher'];

describe('NavLinks — bibliothèques personnalisées', () => {
	it('affiche les noms custom dans le header avec la route et l’état actif', () => {
		const view = render(NavLinks, {
			props: {
				variant: 'header',
				activePath: 'tv',
				activeParentId: SERIES_ID,
				items: buildNavItems(VIEWS)
			}
		});

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		const links = within(nav).getAllByRole('link');
		expect(links.map((link) => link.textContent?.trim())).toEqual(EXPECTED_LABELS);
		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'#/home',
			`#/tv?topParentId=${ANIME_ID}&collectionType=tvshows`,
			`#/movies?topParentId=${FILMS_ID}&collectionType=movies`,
			`#/tv?topParentId=${SERIES_ID}&collectionType=tvshows`,
			'#/search'
		]);

		const active = within(nav).getByRole('link', { name: 'Séries TV' });
		expect(active).toHaveAttribute('aria-current', 'page');
		expect(within(nav).getByRole('link', { name: 'Anime' })).not.toHaveAttribute('aria-current');
	});

	it('rend les mêmes entrées dans le drawer et notifie la navigation', async () => {
		let navigated = 0;
		const items = buildNavItems(VIEWS);
		const view = render(NavLinks, {
			props: {
				variant: 'drawer',
				activePath: 'movies',
				activeParentId: FILMS_ID,
				items,
				onNavigate: () => {
					navigated += 1;
				}
			}
		});

		const nav = view.getByRole('navigation', { name: /navigation principale/i });
		const links = within(nav).getAllByRole('link');
		expect(links.map((link) => link.textContent?.trim())).toEqual(EXPECTED_LABELS);
		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'#/home',
			`#/tv?topParentId=${ANIME_ID}&collectionType=tvshows`,
			`#/movies?topParentId=${FILMS_ID}&collectionType=movies`,
			`#/tv?topParentId=${SERIES_ID}&collectionType=tvshows`,
			'#/search'
		]);
		expect(within(nav).getByRole('link', { name: 'Films' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await fireEvent.click(within(nav).getByRole('link', { name: 'Anime' }));
		expect(navigated).toBe(1);
	});
});
