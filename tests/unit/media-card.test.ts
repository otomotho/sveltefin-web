import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';

import MediaCard from '../../src/lib/home/MediaCard.svelte';
import { makeItem, makeLibrary } from '../factories';
import { renderWithProviders } from '../helpers/render';

describe('carte média', () => {
	it('affiche l’image et bascule sur le monogramme si elle échoue', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeItem({ Name: 'Dune: Part Two' }),
				shape: 'portrait',
				baseUrl: 'http://jellyfin.test',
				accessToken: 'token'
			}
		});

		const image = view.container.querySelector('img');
		expect(image).not.toBeNull();
		expect(image?.getAttribute('src')).toContain('/Items/');
		expect(image?.getAttribute('src')).toContain('api_key=token');

		await fireEvent.error(image!);

		expect(view.container.querySelector('img')).toBeNull();
		expect(view.getByText('D')).toBeInTheDocument();
	});

	it('utilise l’icône de type pour une bibliothèque sans image', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeLibrary({ Name: 'Films', CollectionType: 'movies', ImageTags: {} }),
				shape: 'backdrop',
				compact: true,
				library: true,
				collectionType: 'movies'
			}
		});

		expect(view.getByTestId('library-icon')).toBeInTheDocument();
		expect(view.container.querySelector('img')).toBeNull();
		expect(view.container.querySelector('svg path')).not.toBeNull();
	});

	it('revient à l’icône de bibliothèque si son image échoue', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeLibrary({
					Name: 'Séries',
					CollectionType: 'tvshows',
					ImageTags: { Primary: 'series-tag' }
				}),
				shape: 'backdrop',
				compact: true,
				library: true,
				collectionType: 'tvshows',
				baseUrl: 'http://jellyfin.test',
				accessToken: 'token'
			}
		});

		const image = view.container.querySelector('img');
		expect(image).not.toBeNull();

		await fireEvent.error(image!);

		expect(view.container.querySelector('img')).toBeNull();
		expect(view.getByTestId('library-icon')).toBeInTheDocument();
	});
});
