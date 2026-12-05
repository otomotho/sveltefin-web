/**
 * Sections de l'accueil Live TV (`#/livetv`), transposées de la référence
 * (`src/apps/legacy/controllers/livetv/livetvsuggested.js`) :
 *
 * - « En ce moment » : `GET /LiveTv/Programs/Recommended` avec `IsAiring=true` ;
 * - « Séries », « Films », « Sports », « Jeunesse », « Actualités » : cinq
 *   `GET /LiveTv/Programs` avec `HasAired=false` et un seul drapeau de type.
 *
 * La référence ne borne pas ces requêtes dans le temps (pas de `MinEndDate`) :
 * `HasAired=false` suffit. Le guide, lui, garde sa fenêtre (`window.ts`).
 *
 * Le nombre d'éléments suit `getLimit()` de la référence : 9 en desktop,
 * 24 en mobile (12 × 2, grille défilante horizontalement).
 */
import type {
	ImageType,
	ItemFields,
	LiveTvApiGetLiveTvProgramsRequest,
	LiveTvApiGetRecommendedProgramsRequest
} from '../api/index.js';

export type SuggestionSectionKey = 'onnow' | 'shows' | 'movies' | 'sports' | 'kids' | 'news';

export interface SuggestionSectionDefinition {
	readonly key: SuggestionSectionKey;
	/** Clé i18n du titre (`HeaderOnNow`, `Shows`, …). */
	readonly titleKey: string;
	/** Cible du chevron de section, comme les `sectionTitleTextButton-programs`. */
	readonly href: string;
}

export const SUGGESTION_SECTIONS: readonly SuggestionSectionDefinition[] = [
	{ key: 'onnow', titleKey: 'HeaderOnNow', href: '#/list?type=Programs&IsAiring=true' },
	{ key: 'shows', titleKey: 'Shows', href: '#/list?type=Programs&IsSeries=true&IsMovie=false&IsNews=false' },
	{ key: 'movies', titleKey: 'Movies', href: '#/list?type=Programs&IsMovie=true' },
	{ key: 'sports', titleKey: 'Sports', href: '#/list?type=Programs&IsSports=true' },
	{ key: 'kids', titleKey: 'HeaderForKids', href: '#/list?type=Programs&IsKids=true' },
	{ key: 'news', titleKey: 'News', href: '#/list?type=Programs&IsNews=true' }
];

const RECOMMENDED_IMAGE_TYPES: readonly ImageType[] = ['Primary', 'Thumb', 'Backdrop'];
const UPCOMING_IMAGE_TYPES: readonly ImageType[] = ['Primary', 'Thumb'];
const SHARED_FIELDS: readonly ItemFields[] = ['ChannelInfo', 'PrimaryImageAspectRatio'];

/** `getLimit()` de la référence (`livetvsuggested.js:29-40`). */
export function suggestionLimit(desktop: boolean): number {
	return desktop ? 9 : 24;
}

/** `getLiveTvRecommendedPrograms` de la section « En ce moment ». */
export function buildRecommendedProgramsRequest(
	userId: string,
	limit: number
): LiveTvApiGetRecommendedProgramsRequest {
	return {
		userId,
		isAiring: true,
		limit,
		imageTypeLimit: 1,
		enableImageTypes: [...RECOMMENDED_IMAGE_TYPES],
		enableTotalRecordCount: false,
		fields: ['ChannelInfo', 'PrimaryImageAspectRatio']
	};
}

/**
 * `getLiveTvPrograms` d'une section à venir. Les filtres reprennent mot pour mot
 * ceux de la référence, y compris les `false` explicites de « Séries ».
 */
export function buildUpcomingProgramsRequest(
	userId: string,
	key: Exclude<SuggestionSectionKey, 'onnow'>,
	limit: number
): LiveTvApiGetLiveTvProgramsRequest {
	const base: LiveTvApiGetLiveTvProgramsRequest = {
		userId,
		hasAired: false,
		limit,
		enableTotalRecordCount: false,
		enableImageTypes: [...UPCOMING_IMAGE_TYPES],
		fields: [...SHARED_FIELDS]
	};

	switch (key) {
		case 'shows':
			return {
				...base,
				isMovie: false,
				isSports: false,
				isKids: false,
				isNews: false,
				isSeries: true
			};
		case 'movies':
			return { ...base, isMovie: true, fields: ['ChannelInfo'] };
		case 'sports':
			return { ...base, isSports: true };
		case 'kids':
			return { ...base, isKids: true };
		case 'news':
			return { ...base, isNews: true };
	}
}
