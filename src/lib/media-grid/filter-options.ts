/**
 * Options de filtres d’un onglet de bibliothèque, construites côté serveur.
 *
 * Calqué sur `FilterButton` de `jellyfin-web@6d967b1` : `useQueryFiltersLegacy`
 * (`/Items/Filters`), `useQueryFilters` (`/Items/Filters2`) et `useGetStudios`
 * (`/Studios`). L’appel `/Persons` est ajouté pour le filtre « Personnes »
 * demandé par #29 : `/Items` accepte `personIds`, absent du menu de la
 * référence sur ces onglets.
 *
 * Une panne de `/Items/Filters` rend `null` : la barre de filtres disparaît et
 * la grille reste utilisable. Les sources optionnelles qui échouent sont
 * simplement absentes, sans bloquer les autres sections.
 */
import type {
	BaseItemDto,
	ImageType,
	ItemFields,
	JellyfinApiClient,
	NameValuePair,
	QueryFiltersLegacy
} from '../api/index.js';
import type { MediaGridRoute } from './routes.js';

export interface MediaGridFilterOptions {
	readonly genres: readonly string[];
	readonly years: readonly number[];
	readonly officialRatings: readonly string[];
	readonly tags: readonly string[];
	readonly studios: readonly BaseItemDto[];
	readonly people: readonly BaseItemDto[];
	readonly audioLanguages: readonly NameValuePair[];
	readonly subtitleLanguages: readonly NameValuePair[];
}

export interface MediaGridFilterAvailability {
	readonly studios: boolean;
	readonly people: boolean;
	readonly languages: boolean;
	readonly videoTypes: boolean;
	readonly seriesStatus: boolean;
}

export interface FetchMediaGridFilterOptionsOptions {
	readonly client: Pick<
		JellyfinApiClient,
		'getQueryFiltersLegacy' | 'getQueryFilters' | 'getStudios' | 'getPersons'
	>;
	readonly userId: string;
	readonly route: Pick<MediaGridRoute, 'viewType' | 'includeItemTypes'>;
	readonly parentId?: string | null;
}

const STUDIO_FIELDS: ItemFields[] = ['DateCreated', 'PrimaryImageAspectRatio'];
const STUDIO_IMAGES: ImageType[] = ['Thumb'];

/** Mêmes sections que `FilterButton` pour les onglets de contenu concernés. */
export function getMediaGridFilterAvailability(
	viewType: MediaGridRoute['viewType']
): MediaGridFilterAvailability {
	switch (viewType) {
		case 'movies':
			return {
				studios: true,
				people: true,
				languages: true,
				videoTypes: true,
				seriesStatus: false
			};
		case 'series':
			return { studios: true, people: true, languages: true, videoTypes: true, seriesStatus: true };
		case 'mixed':
			return {
				studios: false,
				people: true,
				languages: true,
				videoTypes: true,
				seriesStatus: false
			};
		case 'videos':
			return {
				studios: false,
				people: true,
				languages: false,
				videoTypes: true,
				seriesStatus: false
			};
		case 'musicvideos':
			return {
				studios: false,
				people: true,
				languages: false,
				videoTypes: true,
				seriesStatus: false
			};
		default:
			return {
				studios: false,
				people: false,
				languages: false,
				videoTypes: false,
				seriesStatus: false
			};
	}
}

function strings(values: readonly string[] | null | undefined): string[] {
	return Array.isArray(values) ? values.filter((value) => typeof value === 'string') : [];
}

function years(values: readonly number[] | null | undefined): number[] {
	if (!Array.isArray(values)) return [];
	return values
		.map((value) => (typeof value === 'number' ? value : Number(value)))
		.filter((value) => Number.isInteger(value));
}

function pairs(values: readonly NameValuePair[] | null | undefined): NameValuePair[] {
	return Array.isArray(values) ? values.filter((value) => typeof value?.Name === 'string') : [];
}

export async function fetchMediaGridFilterOptions(
	options: FetchMediaGridFilterOptionsOptions
): Promise<MediaGridFilterOptions | null> {
	const { client, userId, route } = options;
	const parentId = options.parentId ?? undefined;
	const availability = getMediaGridFilterAvailability(route.viewType);
	const includeItemTypes = [...route.includeItemTypes];

	const requests: [
		Promise<QueryFiltersLegacy>,
		Promise<unknown> | null,
		Promise<unknown> | null,
		Promise<unknown> | null
	] = [
		client.getQueryFiltersLegacy({ userId, parentId, includeItemTypes }),
		availability.languages ? client.getQueryFilters({ userId, parentId, includeItemTypes }) : null,
		availability.studios
			? client.getStudios({
					userId,
					parentId,
					includeItemTypes,
					fields: [...STUDIO_FIELDS],
					enableImageTypes: [...STUDIO_IMAGES],
					enableTotalRecordCount: false
				})
			: null,
		availability.people
			? client.getPersons({
					userId,
					parentId,
					limit: 200,
					enableImages: false
				})
			: null
	];

	const [legacyResult, modernResult, studiosResult, peopleResult] = await Promise.allSettled(
		requests.map((request) => request ?? Promise.resolve(null))
	);

	if (legacyResult.status === 'rejected') return null;
	const legacy = legacyResult.value as QueryFiltersLegacy;

	const modern =
		modernResult.status === 'fulfilled'
			? (modernResult.value as {
					AudioLanguages?: NameValuePair[];
					SubtitleLanguages?: NameValuePair[];
				} | null)
			: null;
	const studios =
		studiosResult.status === 'fulfilled'
			? ((studiosResult.value as { Items?: BaseItemDto[] } | null)?.Items ?? [])
			: [];
	const people =
		peopleResult.status === 'fulfilled'
			? ((peopleResult.value as { Items?: BaseItemDto[] } | null)?.Items ?? [])
			: [];

	return {
		genres: strings(legacy.Genres),
		years: years(legacy.Years),
		officialRatings: strings(legacy.OfficialRatings),
		tags: strings(legacy.Tags),
		studios,
		people,
		audioLanguages: pairs(modern?.AudioLanguages),
		subtitleLanguages: pairs(modern?.SubtitleLanguages)
	};
}
