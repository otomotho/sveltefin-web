import type { BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

import { makeItem } from '../../factories';

/**
 * Réponses de recherche, alignées sur `jellyfin-web@6d967b1`
 * (`features/search/api/*`).
 *
 * - `suggestions` : `getItems` sans terme (favoris + aléatoire) ;
 * - `searchItems` : résultat principal, tous types confondus — le store
 *   regroupe par `Type` comme `useSearchItems` ;
 * - `artists` / `people` : `/Persons` (deux appels, `personTypes` excluants) ;
 * - `studios` : `/Studios` ;
 * - `videos` : éléments `Video` hors films/épisodes/chaînes.
 */
export const suggestionsResponse = {
	Items: [
		makeItem({ Id: 'suggestion-movie', Name: 'Dune: Part Two', Type: 'Movie' }),
		makeItem({ Id: 'suggestion-series', Name: 'Severance', Type: 'Series' }),
		makeItem({ Id: 'suggestion-artist', Name: 'Daft Punk', Type: 'MusicArtist' })
	],
	TotalRecordCount: 3,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const searchItemsResponse = {
	Items: [
		makeItem({
			Id: 'search-movie',
			Name: 'The Matrix',
			Type: 'Movie',
			ProductionYear: 1999
		}),
		makeItem({
			Id: 'search-series',
			Name: 'Matrix: The Series',
			Type: 'Series',
			ProductionYear: 2003
		}),
		makeItem({
			Id: 'search-episode',
			Name: 'The Matrix Reloaded',
			Type: 'Episode',
			SeriesId: 'search-series',
			SeriesName: 'Matrix: The Series'
		}),
		makeItem({ Id: 'search-song', Name: 'Matrix', Type: 'Audio', MediaType: 'Audio' })
	],
	TotalRecordCount: 4,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const artistsResponse = {
	Items: [
		makeItem({
			Id: 'search-artist',
			Name: 'Matrix Artist',
			Type: 'Person',
			ImageTags: { Primary: 'artist-tag' }
		})
	],
	TotalRecordCount: 1,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const peopleResponse = {
	Items: [
		makeItem({
			Id: 'search-person',
			Name: 'Keanu Reeves',
			Type: 'Person',
			ImageTags: { Primary: 'person-tag' }
		})
	],
	TotalRecordCount: 1,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const studiosResponse = {
	Items: [makeItem({ Id: 'search-studio', Name: 'Matrix Studios', Type: 'Studio' })],
	TotalRecordCount: 1,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const videosResponse = {
	Items: [
		makeItem({
			Id: 'search-video',
			Name: 'Matrix documentary',
			Type: 'Video',
			MediaType: 'Video'
		})
	],
	TotalRecordCount: 1,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;

export const emptySearchResponse = {
	Items: [],
	TotalRecordCount: 0,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;
