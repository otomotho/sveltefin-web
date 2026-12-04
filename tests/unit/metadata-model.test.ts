import { describe, expect, it } from 'bun:test';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import {
	buildMetadataItem,
	FIELDS_LOCKED_ON_UPDATE,
	mergeDateInput,
	metadataFormFromItem,
	validateMetadata,
	visibleFields,
	type MetadataFormState
} from '#lib/metadata/model.js';

function movie(overrides: Partial<BaseItemDto> = {}): BaseItemDto {
	return {
		Id: 'item-1',
		Name: 'Le Film',
		Type: 'Movie',
		MediaType: 'Video',
		Path: '/media/films/Le Film (2020)/film.mkv',
		...overrides
	};
}

const EMPTY_FORM: MetadataFormState = {
	name: '',
	originalTitle: '',
	originalLanguage: '',
	sortName: '',
	overview: '',
	tagline: '',
	communityRating: '',
	criticRating: '',
	indexNumber: '',
	parentIndexNumber: '',
	airsBeforeSeason: '',
	airsAfterSeason: '',
	airsBeforeEpisode: '',
	album: '',
	albumArtists: '',
	artists: '',
	seriesName: '',
	status: '',
	displayOrder: '',
	airDays: [],
	airTime: '',
	genres: [],
	tags: [],
	studios: [],
	premiereDate: '',
	dateAdded: '',
	endDate: '',
	productionYear: '',
	height: '',
	aspectRatio: '',
	video3DFormat: '',
	officialRating: '',
	customRating: '',
	seriesRuntime: '',
	placeOfBirth: '',
	contentType: '',
	metadataLanguage: '',
	countryCode: '',
	lockData: false,
	enabledFields: [],
	externalIds: {}
};

function form(overrides: Partial<MetadataFormState> = {}): MetadataFormState {
	return { ...EMPTY_FORM, ...overrides };
}

describe('visibilité des champs selon le type de l’élément', () => {
	it('un film montre titre original, note critique, chemin, langue et ratio', () => {
		const fields = visibleFields(movie());

		expect(fields.originalName).toBe(true);
		expect(fields.originalLanguage).toBe(true);
		expect(fields.criticRating).toBe(true);
		expect(fields.path).toBe(true);
		expect(fields.aspectRatio).toBe(true);
		expect(fields.tagline).toBe(true);
		expect(fields.people).toBe(true);
		expect(fields.displayOrder).toBe(false);
		expect(fields.indexNumber).toBe(false);
		expect(fields.status).toBe(false);
	});

	it('une série montre statut, jours de diffusion, durée et ordre d’affichage', () => {
		const fields = visibleFields(movie({ Type: 'Series', MediaType: undefined }));

		expect(fields.status).toBe(true);
		expect(fields.airDays).toBe(true);
		expect(fields.airTime).toBe(true);
		expect(fields.seriesRuntime).toBe(true);
		expect(fields.displayOrder).toBe(true);
		expect(fields.endDate).toBe(true);
		expect(fields.originalName).toBe(true);
		expect(fields.criticRating).toBe(false);
		expect(fields.tagline).toBe(false);
	});

	it('un épisode spécial (saison 0) montre les numéros de diffusion spéciale', () => {
		const fields = visibleFields(
			movie({ Type: 'Episode', MediaType: 'Video', ParentIndexNumber: 0 })
		);

		expect(fields.specialEpisodeInfo).toBe(true);
		expect(fields.indexNumber).toBe(true);
		expect(fields.parentIndexNumber).toBe(true);
		expect(fields.originalName).toBe(true);
		expect(fields.tagline).toBe(false);
	});

	it('une personne masque genres, studios et note communautaire, et montre le lieu de naissance', () => {
		const fields = visibleFields(movie({ Type: 'Person' }));

		expect(fields.people).toBe(false);
		expect(fields.genres).toBe(false);
		expect(fields.studios).toBe(false);
		expect(fields.communityRating).toBe(false);
		expect(fields.placeOfBirth).toBe(true);
		expect(fields.originalName).toBe(true);
		expect(fields.endDate).toBe(true);
	});

	it('une chaîne TV masque métadonnées, aperçu et années mais garde la classification', () => {
		const fields = visibleFields(movie({ Type: 'TvChannel', MediaType: 'Video' }));

		expect(fields.metadataSettings).toBe(false);
		expect(fields.overview).toBe(false);
		expect(fields.premiereDate).toBe(false);
		expect(fields.productionYear).toBe(false);
		expect(fields.officialRating).toBe(true);
		expect(fields.customRating).toBe(false);
		expect(fields.height).toBe(true);
		expect(fields.aspectRatio).toBe(false);
		expect(fields.people).toBe(false);
	});

	it('le chemin est masqué quand le serveur l’interdit à l’affichage', () => {
		expect(visibleFields(movie({ EnableMediaSourceDisplay: false })).path).toBe(false);
		expect(visibleFields(movie({ Path: null })).path).toBe(false);
	});
});

describe('lecture du formulaire depuis l’élément', () => {
	it('reprend les champs éditables et formate les dates en jour', () => {
		const state = metadataFormFromItem(
			movie({
				Name: 'Le Film',
				OriginalTitle: 'The Movie',
				ForcedSortName: 'Film, Le',
				PremiereDate: '2020-05-14T20:00:00.0000000Z',
				DateCreated: '2021-01-02T03:04:05.0000000Z',
				Taglines: ['Une aventure'],
				Genres: ['Drame'],
				Tags: ['noir'],
				Studios: [{ Name: 'Studio A' }, { Name: null }],
				People: [{ Name: 'Actrice', Type: 'Actor', Role: 'Héroïne' }],
				ProviderIds: { Imdb: 'tt1234567' },
				LockedFields: ['Overview'],
				LockData: true,
				RunTimeTicks: 5_400_000_000
			})
		);

		expect(state.name).toBe('Le Film');
		expect(state.originalTitle).toBe('The Movie');
		expect(state.sortName).toBe('Film, Le');
		expect(state.premiereDate).toBe('2020-05-14');
		expect(state.dateAdded).toBe('2021-01-02');
		expect(state.tagline).toBe('Une aventure');
		expect(state.genres).toEqual(['Drame']);
		expect(state.tags).toEqual(['noir']);
		expect(state.studios).toEqual(['Studio A']);
		expect(state.externalIds).toEqual({ Imdb: 'tt1234567' });
		expect(state.lockData).toBe(true);
		expect(state.seriesRuntime).toBe('9');
	});

	it('liste les champs activés comme l’inverse des champs verrouillés', () => {
		const state = metadataFormFromItem(movie({ LockedFields: ['Overview', 'Genres'] }));

		expect(state.enabledFields).not.toContain('Overview');
		expect(state.enabledFields).not.toContain('Genres');
		expect(state.enabledFields).toContain('Name');
		expect(state.enabledFields).toEqual(
			expect.arrayContaining(
				FIELDS_LOCKED_ON_UPDATE.filter((field) => field !== 'Overview' && field !== 'Genres')
			)
		);
	});
});

describe('fusion des dates', () => {
	it('conserve l’heure d’origine quand la date n’a pas changé', () => {
		expect(mergeDateInput('2020-05-14', '2020-05-14T20:00:00.0000000Z')).toBe(
			'2020-05-14T20:00:00.000Z'
		);
	});

	it('n’invente pas d’heure quand la date change', () => {
		expect(mergeDateInput('2020-06-01', '2020-05-14T20:00:00.0000000Z')).toBe('2020-06-01');
	});

	it('conserve la date serveur quand le champ est vidé (jamais d’effacement)', () => {
		expect(mergeDateInput('', '2020-05-14T20:00:00Z')).toBe('2020-05-14T20:00:00Z');
		expect(mergeDateInput('', null)).toBeNull();
	});
});

describe('construction du DTO de sauvegarde', () => {
	it('transforme studios et artistes en objets et garde les identifiants externes', () => {
		const item = movie({ ProviderIds: { Tmdb: '42' } });
		const built = buildMetadataItem(
			item,
			form({
				name: 'Le Film',
				studios: ['Studio A', 'Studio B'],
				artists: 'Artiste 1; Artiste 2',
				albumArtists: 'Album 1',
				genres: ['Drame'],
				tags: ['noir'],
				externalIds: { Imdb: 'tt1234567' },
				enabledFields: ['Name', 'Overview']
			})
		);

		expect(built.Id).toBe('item-1');
		expect(built.Name).toBe('Le Film');
		expect(built.Studios).toEqual([{ Name: 'Studio A' }, { Name: 'Studio B' }]);
		expect(built.ArtistItems).toEqual([{ Name: 'Artiste 1' }, { Name: 'Artiste 2' }]);
		expect(built.AlbumArtists).toEqual([{ Name: 'Album 1' }]);
		expect(built.ProviderIds).toEqual({ Tmdb: '42', Imdb: 'tt1234567' });
		// Cases décochées = champs verrouillés : l'inverse des champs activés.
		expect(built.LockedFields).not.toContain('Name');
		expect(built.LockedFields).not.toContain('Overview');
		expect(built.LockedFields).toContain('Genres');
	});

	it('préserve l’heure des dates inchangées et vide les champs absents', () => {
		const item = movie({ PremiereDate: '2020-05-14T20:00:00.0000000Z' });
		const built = buildMetadataItem(
			item,
			form({
				name: 'Le Film',
				premiereDate: '2020-05-14',
				communityRating: '',
				criticRating: '7.5'
			})
		);

		expect(built.PremiereDate).toBe('2020-05-14T20:00:00.000Z');
		expect(built.CommunityRating).toBeUndefined();
		expect(built.CriticRating).toBe(7.5);
		expect(built.Taglines).toEqual([]);
	});

	it('ne perd pas une date serveur quand le champ du formulaire est vide', () => {
		const item = movie({ DateCreated: '2021-01-02T03:04:05.0000000Z' });
		const built = buildMetadataItem(item, form({ name: 'Le Film', dateAdded: '' }));

		expect(built.DateCreated).toBe('2021-01-02T03:04:05.0000000Z');
	});

	it('ajoute lieu de naissance (Person) et durée (Series) comme la référence', () => {
		const person = buildMetadataItem(
			movie({ Type: 'Person' }),
			form({
				name: 'Actrice',
				placeOfBirth: 'Lyon'
			})
		);
		expect(person.ProductionLocations).toEqual(['Lyon']);

		const series = buildMetadataItem(
			movie({ Type: 'Series' }),
			form({
				name: 'Série',
				seriesRuntime: '52'
			})
		);
		expect(series.RunTimeTicks).toBe(31_200_000_000);

		const noRuntime = buildMetadataItem(movie({ Type: 'Series' }), form({ name: 'Série' }));
		expect(noRuntime.RunTimeTicks).toBeNull();
	});

	it('envoie les jours de diffusion cochés et l’aperçu', () => {
		const built = buildMetadataItem(
			movie({ Type: 'Series' }),
			form({
				name: 'Série',
				airDays: ['Monday', 'Friday'],
				airTime: '20:30',
				overview: 'Résumé',
				status: 'Continuing'
			})
		);

		expect(built.AirDays).toEqual(['Monday', 'Friday']);
		expect(built.AirTime).toBe('20:30');
		expect(built.Overview).toBe('Résumé');
		expect(built.Status).toBe('Continuing');
	});
});

describe('validation locale', () => {
	it('refuse un titre vide', () => {
		expect(validateMetadata(form({ name: '   ' })).name).toBeDefined();
		expect(validateMetadata(form({ name: '' })).name).toBeDefined();
	});

	it('refuse une note communautaire hors de 0 à 10', () => {
		expect(
			validateMetadata(form({ name: 'X', communityRating: '11' })).communityRating
		).toBeDefined();
		expect(
			validateMetadata(form({ name: 'X', communityRating: '-1' })).communityRating
		).toBeDefined();
		expect(
			validateMetadata(form({ name: 'X', communityRating: '8.5' })).communityRating
		).toBeUndefined();
	});

	it('refuse les nombres invalides (note critique, année, numéros)', () => {
		const errors = validateMetadata(
			form({
				name: 'X',
				criticRating: 'abc',
				productionYear: '20xx',
				indexNumber: '-2',
				seriesRuntime: '0.5'
			})
		);

		expect(errors.criticRating).toBeDefined();
		expect(errors.productionYear).toBeDefined();
		expect(errors.indexNumber).toBeDefined();
		expect(errors.seriesRuntime).toBeDefined();
	});

	it('accepte un formulaire valide', () => {
		const errors = validateMetadata(
			form({ name: 'X', communityRating: '0', criticRating: '9.1', productionYear: '2020' })
		);
		expect(errors).toEqual({});
	});
});
