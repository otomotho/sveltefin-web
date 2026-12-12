import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';

import MediaCard from '../../src/lib/ui/media-card/MediaCard.svelte';
import { makeItem, makeLibrary } from '../factories';
import { cardImage, imageSizes, imageSrcSet, imageUrl } from '../../src/lib/ui/media-card/image.js';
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
		expect(image?.getAttribute('src')).not.toContain('api_key=');
		expect(image?.getAttribute('src')).toContain('tag=');
		expect(image?.getAttribute('src')).toContain('quality=80');
		// Image responsive : plusieurs largeurs et `sizes`, jamais le 400×600 plein tarif.
		expect(image?.getAttribute('srcset')).toContain('240w');
		expect(image?.getAttribute('srcset')).toContain('640w');
		expect(image?.getAttribute('sizes')).toContain('vw');
		expect(image?.getAttribute('fetchpriority')).toBe('low');

		await fireEvent.error(image!);

		expect(view.container.querySelector('img')).toBeNull();
		expect(view.getByText('D')).toBeInTheDocument();
	});

	it('affiche le nom complet pour une saison sans affiche (carte texte de la référence)', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeItem({ Name: 'Saison 1', Type: 'Season', ImageTags: {} }),
				shape: 'portrait',
				defaultText: true
			}
		});

		expect(view.container.querySelector('.card-default-text')?.textContent).toBe('Saison 1');
		expect(view.container.querySelector('.card-fallback')).toBeNull();
	});

	it('affiche la progression d’un épisode déjà commencé', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeItem({
					Name: 'The We We Are',
					Type: 'Episode',
					SeriesName: 'Severance',
					SeriesId: 'series-1',
					SeriesPrimaryImageTag: 'series-tag',
					ImageTags: {},
					UserData: { PlayedPercentage: 42.4, Played: false }
				}),
				shape: 'backdrop'
			}
		});

		const progress = view.container.querySelector('progress');
		expect(progress).not.toBeNull();
		expect(progress?.getAttribute('value')).toBe('42');
		expect(progress?.getAttribute('max')).toBe('100');
		expect(progress?.getAttribute('aria-label')).toBe('The We We Are — 42%');
	});

	it('déduit la progression d’un épisode de sa position de lecture', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeItem({
					Name: 'Chikhai Bardo',
					Type: 'Episode',
					RunTimeTicks: 30_000_000_000,
					ImageTags: {},
					BackdropImageTags: [],
					UserData: {
						PlayedPercentage: undefined,
						PlaybackPositionTicks: 4_500_000_000,
						Played: false
					}
				}),
				shape: 'backdrop'
			}
		});

		expect(view.container.querySelector('progress')?.getAttribute('value')).toBe('15');
	});

	it('une série achevée affiche la marque vue, sans barre de progression', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeItem({
					Name: 'Severance',
					Type: 'Series',
					UserData: { Played: true, PlayedPercentage: 100 }
				}),
				shape: 'portrait'
			}
		});

		expect(view.container.querySelector('progress')).toBeNull();
		expect(view.container.querySelector('.played')).not.toBeNull();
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

	it('ouvre une tuile de bibliothèque sur la vue de sa bibliothèque', async () => {
		const view = await renderWithProviders(MediaCard, {
			props: {
				item: makeLibrary({ Name: 'Films', CollectionType: 'movies', ImageTags: {} }),
				shape: 'backdrop',
				compact: true,
				library: true,
				collectionType: 'movies'
			}
		});

		expect(view.getByTestId('home-card').getAttribute('href')).toBe(
			'#/movies?topParentId=11111111111111111111111111111111&collectionType=movies'
		);
	});
});

describe('image de carte partagée', () => {
	it('résout l’image parente et construit une URL traçable', () => {
		const item = {
			...makeItem({ SeriesId: 'series-1', SeriesPrimaryImageTag: 'series-tag' }),
			Id: 'ep-1',
			ImageTags: {}
		};
		const image = cardImage(item, 'portrait');
		expect(image).toEqual({ id: 'series-1', type: 'Primary', tag: 'series-tag' });

		const url = imageUrl('http://jellyfin.test/', 'token', image!, 'portrait');
		expect(url).toContain('/Items/series-1/Images/Primary');
		expect(url).toContain('fillWidth=240');
		expect(url).toContain('fillHeight=360');
		expect(url).toContain('tag=series-tag');
		expect(url).not.toContain('api_key=');
		expect(url).toContain('quality=80');
	});

	it('construit un srcset qui conserve le ratio de la forme', () => {
		const image = cardImage(makeItem({ Name: 'Dune' }), 'portrait')!;
		const srcset = imageSrcSet('http://jellyfin.test', 'token', image, 'portrait');

		expect(srcset).toContain('fillWidth=240&fillHeight=360&quality=80');
		expect(srcset).toContain('fillWidth=640&fillHeight=960&quality=80');
		expect(srcset).toContain(' 640w');
		expect(imageSizes('portrait')).toContain('45vw');
	});
});
