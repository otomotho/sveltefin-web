import type { BaseItemDtoQueryResult } from '@jellyfin/sdk/lib/generated-client/models';

/** GET /Users/{userId}/Views — bibliothèques de l’utilisateur. */
export const librariesResponse = {
	Items: [
		{
			Name: 'Films',
			ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
			Id: '11111111111111111111111111111111',
			DateCreated: '2023-01-14T10:00:00.0000000Z',
			SortName: 'films',
			IsFolder: true,
			Type: 'CollectionFolder',
			CollectionType: 'movies',
			UserData: {
				PlaybackPositionTicks: 0,
				PlayCount: 0,
				IsFavorite: false,
				Played: false,
				Key: '11111111111111111111111111111111'
			},
			ImageTags: {},
			BackdropImageTags: []
		},
		{
			Name: 'Séries',
			ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
			Id: '22222222222222222222222222222222',
			DateCreated: '2023-01-14T10:00:00.0000000Z',
			SortName: 'series',
			IsFolder: true,
			Type: 'CollectionFolder',
			CollectionType: 'tvshows',
			UserData: {
				PlaybackPositionTicks: 0,
				PlayCount: 0,
				IsFavorite: false,
				Played: false,
				Key: '22222222222222222222222222222222'
			},
			ImageTags: {},
			BackdropImageTags: []
		},
		{
			Name: 'Musique',
			ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
			Id: '33333333333333333333333333333333',
			DateCreated: '2023-01-14T10:00:00.0000000Z',
			SortName: 'musique',
			IsFolder: true,
			Type: 'CollectionFolder',
			CollectionType: 'music',
			UserData: {
				PlaybackPositionTicks: 0,
				PlayCount: 0,
				IsFavorite: false,
				Played: false,
				Key: '33333333333333333333333333333333'
			},
			ImageTags: {},
			BackdropImageTags: []
		}
	],
	TotalRecordCount: 3,
	StartIndex: 0
} satisfies BaseItemDtoQueryResult;
