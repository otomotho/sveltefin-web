/**
 * Modèle pur de l'éditeur de métadonnées (#59).
 *
 * Porté de `components/metadataEditor/metadataEditor.js` de la référence :
 * quels champs s'affichent selon le type d'élément, comment le formulaire est
 * rempli, comment les dates conservent leur heure et quel DTO part à
 * `POST /Items/{id}`. Aucun accès réseau ici : le modèle reste testable seul.
 */
import type { BaseItemDto, BaseItemPerson } from '#lib/api/index.js';

/** Champs dont l'activation conditionne le rafraîchissement des métadonnées. */
export const FIELDS_LOCKED_ON_UPDATE = [
	'Name',
	'Overview',
	'Genres',
	'OfficialRating',
	'Cast',
	'ProductionLocations',
	'Studios',
	'Tags'
] as const;

/** Types de personne proposés par le sélecteur (`PersonKind`, sans `Unknown`). */
export const PERSON_KINDS = [
	'Actor',
	'Director',
	'Writer',
	'GuestStar',
	'Producer',
	'Conductor',
	'Lyricist',
	'Arranger',
	'Engineer',
	'Mixer',
	'Remixer',
	'Creator',
	'Artist',
	'AlbumArtist',
	'Author',
	'Illustrator',
	'Penciller',
	'Inker',
	'Colorist',
	'Letterer',
	'CoverArtist',
	'Editor',
	'Translator',
	'Narrator'
] as const;

/** Jours de diffusion, comme la référence (`Sunday` → `Saturday`). */
export const AIR_DAYS = [
	'Sunday',
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday'
] as const;

/** Types d'image proposés au téléchargement distant et à l'envoi. */
export const IMAGE_TYPES = [
	'Primary',
	'Art',
	'Backdrop',
	'Banner',
	'Box',
	'BoxRear',
	'Disc',
	'Logo',
	'Menu',
	'Thumb'
] as const;

export type MetadataImageType = (typeof IMAGE_TYPES)[number];

/** Ordre d'affichage d'une série ou d'une boîte d'ensemble. */
export const DISPLAY_ORDERS = [
	{ value: '', labelKey: 'Aired' },
	{ value: 'originalAirDate', labelKey: 'OriginalAirDate' },
	{ value: 'absolute', labelKey: 'Absolute' },
	{ value: 'dvd', labelKey: 'App.MetadataDvd' },
	{ value: 'digital', labelKey: 'Digital' },
	{ value: 'storyArc', labelKey: 'StoryArc' },
	{ value: 'production', labelKey: 'Production' },
	{ value: 'tv', labelKey: 'TV' },
	{ value: 'alternate', labelKey: 'Alternate' },
	{ value: 'regional', labelKey: 'Regional' },
	{ value: 'altdvd', labelKey: 'AlternateDVD' }
] as const;

/** Ordre d'affichage d'une boîte d'ensemble (la référence n'en propose que trois). */
export const BOXSET_DISPLAY_ORDERS = [
	{ value: 'Default', labelKey: 'DateModified' },
	{ value: 'SortName', labelKey: 'SortName' },
	{ value: 'PremiereDate', labelKey: 'ReleaseDate' }
] as const;

/** Statuts d'une série (`SeriesStatus`). */
export const SERIES_STATUSES = ['Continuing', 'Ended', 'Unreleased'] as const;

/** Formats 3D proposés par la référence. */
export const VIDEO_3D_FORMATS = [
	{ value: 'HalfSideBySide', label: 'HSBS' },
	{ value: 'HalfTopAndBottom', label: 'HTAB' },
	{ value: 'FullSideBySide', label: 'FSBS' },
	{ value: 'FullTopAndBottom', label: 'FTAB' },
	{ value: 'MVC', label: 'MVC' }
] as const;

/** Résolutions proposées pour une chaîne TV (hauteur en pixels). */
export const CHANNEL_RESOLUTIONS = [
	{ value: '480', labelKey: 'ChannelResolutionSD' },
	{ value: '576', labelKey: 'ChannelResolutionSDPAL' },
	{ value: '720', labelKey: 'ChannelResolutionHD' },
	{ value: '1080', labelKey: 'ChannelResolutionFullHD' },
	{ value: '2160', labelKey: 'ChannelResolutionUHD4K' }
] as const;

export type LockedFieldValue = (typeof FIELDS_LOCKED_ON_UPDATE)[number] | 'Runtime';

/** Liste des champs de l'écran, dans l'ordre du formulaire de la référence. */
export interface MetadataVisibility {
	contentType: boolean;
	path: boolean;
	originalName: boolean;
	originalLanguage: boolean;
	dateAdded: boolean;
	status: boolean;
	artists: boolean;
	albumArtists: boolean;
	seriesName: boolean;
	album: boolean;
	parentIndexNumber: boolean;
	indexNumber: boolean;
	communityRating: boolean;
	criticRating: boolean;
	tagline: boolean;
	overview: boolean;
	premiereDate: boolean;
	productionYear: boolean;
	placeOfBirth: boolean;
	endDate: boolean;
	airDays: boolean;
	airTime: boolean;
	seriesRuntime: boolean;
	officialRating: boolean;
	customRating: boolean;
	height: boolean;
	aspectRatio: boolean;
	video3DFormat: boolean;
	displayOrder: boolean;
	specialEpisodeInfo: boolean;
	people: boolean;
	genres: boolean;
	studios: boolean;
	tags: boolean;
	metadataSettings: boolean;
}

/** État du formulaire : tout est une chaîne, comme les champs HTML de la référence. */
export interface MetadataFormState {
	name: string;
	originalTitle: string;
	originalLanguage: string;
	sortName: string;
	overview: string;
	tagline: string;
	communityRating: string;
	criticRating: string;
	indexNumber: string;
	parentIndexNumber: string;
	airsBeforeSeason: string;
	airsAfterSeason: string;
	airsBeforeEpisode: string;
	album: string;
	albumArtists: string;
	artists: string;
	seriesName: string;
	status: string;
	displayOrder: string;
	airDays: string[];
	airTime: string;
	genres: string[];
	tags: string[];
	studios: string[];
	premiereDate: string;
	dateAdded: string;
	endDate: string;
	productionYear: string;
	height: string;
	aspectRatio: string;
	video3DFormat: string;
	officialRating: string;
	customRating: string;
	seriesRuntime: string;
	placeOfBirth: string;
	contentType: string;
	metadataLanguage: string;
	countryCode: string;
	lockData: boolean;
	/** Champs activés (l'inverse de `LockedFields`) ; `Runtime` n'existe que pour une série. */
	enabledFields: LockedFieldValue[];
	externalIds: Record<string, string>;
}

export interface MetadataErrors {
	name?: string;
	communityRating?: string;
	criticRating?: string;
	productionYear?: string;
	indexNumber?: string;
	parentIndexNumber?: string;
	seriesRuntime?: string;
}

const HIDDEN_SECTION_TYPES = new Set(['Person', 'Genre', 'Studio', 'MusicGenre', 'TvChannel']);
const ORIGINAL_NAME_TYPES = new Set(['Series', 'Season', 'Episode', 'Movie', 'Trailer', 'Person']);

export function visibleFields(item: BaseItemDto): MetadataVisibility {
	const type = item.Type ?? '';
	const mediaType = item.MediaType ?? '';
	const isVideo = mediaType === 'Video';
	const isTvChannel = type === 'TvChannel';
	const hiddenSections = HIDDEN_SECTION_TYPES.has(type);

	return {
		contentType: true,
		path: Boolean(item.Path) && item.EnableMediaSourceDisplay !== false,
		originalName: ORIGINAL_NAME_TYPES.has(type),
		originalLanguage: type === 'Series' || isVideo,
		dateAdded: !isTvChannel,
		status: type === 'Series',
		artists: type === 'Audio' || type === 'MusicAlbum' || type === 'MusicVideo',
		albumArtists: type === 'Audio' || type === 'MusicAlbum' || type === 'MusicVideo',
		seriesName: type === 'Book',
		album: type === 'Audio' || type === 'MusicVideo',
		parentIndexNumber: type === 'Audio' || type === 'Episode',
		indexNumber: type === 'Audio' || type === 'Episode' || type === 'Season',
		communityRating: !hiddenSections,
		criticRating: type === 'Movie' || type === 'Trailer',
		tagline: isVideo && type !== 'Episode' && !isTvChannel,
		overview: !isTvChannel,
		premiereDate: !isTvChannel,
		productionYear: !isTvChannel,
		placeOfBirth: type === 'Person',
		endDate: type === 'Series' || type === 'Person',
		airDays: type === 'Series',
		airTime: type === 'Series',
		seriesRuntime: type === 'Series',
		// Une chaîne TV garde la classification officielle, les autres la masquent.
		officialRating: !hiddenSections || isTvChannel,
		customRating: !hiddenSections,
		height: isVideo && isTvChannel,
		aspectRatio: isVideo && !isTvChannel,
		video3DFormat: isVideo && !isTvChannel,
		displayOrder: type === 'Series' || type === 'BoxSet',
		specialEpisodeInfo: type === 'Episode' && item.ParentIndexNumber === 0,
		people: !hiddenSections,
		genres: !hiddenSections,
		studios: !hiddenSections,
		tags: true,
		metadataSettings: !isTvChannel
	};
}

/** Champs verrouillables de l'élément, dans l'ordre de la référence. */
export function lockableFields(item: BaseItemDto): LockedFieldValue[] {
	const fields: LockedFieldValue[] = [...FIELDS_LOCKED_ON_UPDATE];
	if (item.Type === 'Series') fields.push('Runtime');
	return fields;
}

/** État vide du formulaire, avant le chargement de l'élément. */
export function emptyMetadataForm(): MetadataFormState {
	return {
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
}

function text(value: string | number | null | undefined): string {
	return value === null || value === undefined ? '' : String(value);
}

function dayOf(iso: string | null | undefined): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	return date.toISOString().slice(0, 10);
}

export function metadataFormFromItem(item: BaseItemDto): MetadataFormState {
	const fields = lockableFields(item);
	const locked = item.LockedFields ?? [];

	return {
		name: text(item.Name),
		originalTitle: text(item.OriginalTitle),
		originalLanguage: text(item.OriginalLanguage),
		sortName: text(item.ForcedSortName),
		overview: text(item.Overview),
		tagline: item.Taglines?.length ? text(item.Taglines[0]) : '',
		communityRating: text(item.CommunityRating),
		criticRating: text(item.CriticRating),
		indexNumber: text(item.IndexNumber),
		parentIndexNumber: text(item.ParentIndexNumber),
		airsBeforeSeason: text(item.AirsBeforeSeasonNumber),
		airsAfterSeason: text(item.AirsAfterSeasonNumber),
		airsBeforeEpisode: text(item.AirsBeforeEpisodeNumber),
		album: text(item.Album),
		albumArtists: (item.AlbumArtists ?? []).map((artist) => text(artist.Name)).join(';'),
		artists: (item.ArtistItems ?? []).map((artist) => text(artist.Name)).join(';'),
		seriesName: text(item.SeriesName),
		status: text(item.Status),
		displayOrder: text(item.DisplayOrder),
		airDays: [...(item.AirDays ?? [])],
		airTime: text(item.AirTime),
		genres: [...(item.Genres ?? [])],
		tags: [...(item.Tags ?? [])],
		studios: (item.Studios ?? [])
			.map((studio) => text(studio.Name))
			.filter((name) => name.length > 0),
		premiereDate: dayOf(item.PremiereDate),
		dateAdded: dayOf(item.DateCreated),
		endDate: dayOf(item.EndDate),
		productionYear: text(item.ProductionYear),
		height: text(item.Height),
		aspectRatio: text(item.AspectRatio),
		video3DFormat: text(item.Video3DFormat),
		officialRating: text(item.OfficialRating),
		customRating: text(item.CustomRating),
		seriesRuntime: item.RunTimeTicks ? String(Math.round(item.RunTimeTicks / 600_000_000)) : '',
		placeOfBirth: item.ProductionLocations?.length ? text(item.ProductionLocations[0]) : '',
		contentType: '',
		metadataLanguage: text(item.PreferredMetadataLanguage),
		countryCode: text(item.PreferredMetadataCountryCode),
		lockData: item.LockData ?? false,
		enabledFields: fields.filter((field) => !locked.includes(field)),
		externalIds: { ...(item.ProviderIds ?? {}) } as Record<string, string>
	};
}

/**
 * Conserve l'heure d'origine d'une date quand le jour saisi est inchangé
 * (`getDateValue` de la référence).
 *
 * Un champ vidé rend la valeur serveur inchangée : une date absente du
 * formulaire ne doit jamais l'effacer (`DateCreated: null` sur un élément qui en
 * a une serait une perte de donnée). La référence renvoie `null` ; c'est une
 * divergence volontaire, confirmée en revue.
 */
export function mergeDateInput(
	input: string,
	currentIso: string | null | undefined
): string | null {
	if (!input) return currentIso ?? null;

	const current = currentIso ? new Date(currentIso) : null;
	if (!current || Number.isNaN(current.getTime())) return input;

	const iso = current.toISOString();
	const [day, time] = iso.split('T');
	return day.startsWith(input) ? `${input}T${time}` : input;
}

function toNumber(value: string): number | null {
	if (value.trim() === '') return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}

function toPeopleList(value: string): { Name: string }[] {
	return value
		.trim()
		.split(';')
		.map((name) => name.trim())
		.filter((name) => name.length > 0)
		.map((name) => ({ Name: name }));
}

/**
 * DTO envoyé à `updateItem`, aligné sur `onSubmit` de la référence : mêmes
 * champs, mêmes conversions (studios en objets, jours cochés, heures de date
 * préservées, `People` repris tel quel, verrous = inverse des champs activés).
 */
export function buildMetadataItem(
	item: BaseItemDto,
	state: MetadataFormState,
	people: BaseItemPerson[] = item.People ?? []
): BaseItemDto {
	const fields = lockableFields(item);
	const locked = fields.filter((field) => !state.enabledFields.includes(field));
	const providerIds: Record<string, string> = { ...(item.ProviderIds ?? {}) } as Record<
		string,
		string
	>;

	for (const [key, value] of Object.entries(state.externalIds)) {
		providerIds[key] = value;
	}

	const built: BaseItemDto = {
		Id: item.Id,
		Name: state.name,
		OriginalTitle: state.originalTitle,
		OriginalLanguage: state.originalLanguage,
		ForcedSortName: state.sortName,
		CommunityRating: toNumber(state.communityRating) ?? undefined,
		CriticRating: toNumber(state.criticRating) ?? undefined,
		IndexNumber: toNumber(state.indexNumber),
		AirsBeforeSeasonNumber: toNumber(state.airsBeforeSeason),
		AirsAfterSeasonNumber: toNumber(state.airsAfterSeason),
		AirsBeforeEpisodeNumber: toNumber(state.airsBeforeEpisode),
		ParentIndexNumber: toNumber(state.parentIndexNumber),
		DisplayOrder: state.displayOrder,
		Album: state.album,
		AlbumArtists: toPeopleList(state.albumArtists),
		ArtistItems: toPeopleList(state.artists),
		SeriesName: state.seriesName,
		Overview: state.overview,
		Status: state.status,
		AirDays: [...state.airDays] as BaseItemDto['AirDays'],
		AirTime: state.airTime,
		Genres: [...state.genres],
		Tags: [...state.tags],
		Studios: state.studios.map((name) => ({ Name: name })),
		PremiereDate: mergeDateInput(state.premiereDate, item.PremiereDate),
		DateCreated: mergeDateInput(state.dateAdded, item.DateCreated),
		EndDate: mergeDateInput(state.endDate, item.EndDate),
		ProductionYear: toNumber(state.productionYear),
		Height: toNumber(state.height),
		AspectRatio: state.aspectRatio,
		Video3DFormat: (state.video3DFormat || undefined) as BaseItemDto['Video3DFormat'],
		OfficialRating: state.officialRating,
		CustomRating: state.customRating,
		People: people,
		LockData: state.lockData,
		LockedFields: locked,
		ProviderIds: providerIds,
		PreferredMetadataLanguage: state.metadataLanguage,
		PreferredMetadataCountryCode: state.countryCode,
		Taglines: state.tagline ? [state.tagline] : []
	};

	if (item.Type === 'Person') {
		built.ProductionLocations = state.placeOfBirth ? [state.placeOfBirth] : [];
	}

	if (item.Type === 'Series') {
		const runtime = toNumber(state.seriesRuntime);
		built.RunTimeTicks = runtime === null ? null : runtime * 600_000_000;
	}

	return built;
}

/** Validation locale avant l'appel réseau ; les valeurs sont des clés i18n. */
export function validateMetadata(state: MetadataFormState): MetadataErrors {
	const errors: MetadataErrors = {};

	if (state.name.trim().length === 0) {
		errors.name = 'App.MetadataNameRequired';
	}

	const community = toNumber(state.communityRating);
	if (
		state.communityRating.trim() !== '' &&
		(community === null || community < 0 || community > 10)
	) {
		errors.communityRating = 'App.MetadataRatingRange';
	}

	if (state.criticRating.trim() !== '' && toNumber(state.criticRating) === null) {
		errors.criticRating = 'App.MetadataNumberInvalid';
	}

	if (state.productionYear.trim() !== '' && !/^\d{1,4}$/.test(state.productionYear.trim())) {
		errors.productionYear = 'App.MetadataNumberInvalid';
	}

	if (state.indexNumber.trim() !== '' && !/^\d+$/.test(state.indexNumber.trim())) {
		errors.indexNumber = 'App.MetadataNumberInvalid';
	}

	if (state.parentIndexNumber.trim() !== '' && !/^\d+$/.test(state.parentIndexNumber.trim())) {
		errors.parentIndexNumber = 'App.MetadataNumberInvalid';
	}

	if (state.seriesRuntime.trim() !== '' && !/^\d+$/.test(state.seriesRuntime.trim())) {
		errors.seriesRuntime = 'App.MetadataNumberInvalid';
	}

	return errors;
}

/** Clé de comparaison pour savoir si le formulaire a été modifié. */
export function metadataSignature(
	item: BaseItemDto,
	state: MetadataFormState,
	people: BaseItemPerson[] = item.People ?? []
): string {
	return JSON.stringify(buildMetadataItem(item, state, people));
}
