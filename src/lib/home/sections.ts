/**
 * Résolution des sections de l'accueil, calquée sur
 * `jellyfin-web@6d967b1` (`src/components/homesections/homesections.js`).
 *
 * L'ordre vient des préférences `homesection0..9` ; `latestmedia` se déploie en
 * une section par vue éligible, et le mode TV ajoute les tuiles de bibliothèques
 * si aucune section de bibliothèque n'est présente. Les sections hors périmètre
 * de M2 (Live TV, enregistrements actifs) sont ignorées sans requête.
 */
import type {
	BaseItemDto,
	LibraryApiGetLatestMediaRequest,
	LibraryApiGetResumeItemsRequest,
	ShowApiGetNextUpRequest
} from '../api/index.js';
import {
	DEFAULT_HOME_SECTIONS,
	homeSectionPref,
	type HomeSectionType,
	type PrefDefinition
} from '../prefs/index.js';
import type { LayoutMode } from '../layout/detect.js';

export type ResumeMediaType = 'Video' | 'Audio' | 'Book';

export interface SectionPrefs {
	get<T>(pref: PrefDefinition<T>): T;
}

export type HomeSectionSpec =
	| { readonly id: 'smalllibrarytiles'; readonly kind: 'libraryTiles' }
	| { readonly id: 'librarybuttons'; readonly kind: 'libraryButtons' }
	| {
			readonly id: 'resume' | 'resumeaudio' | 'resumebook';
			readonly kind: 'resume';
			readonly mediaType: ResumeMediaType;
	  }
	| { readonly id: 'nextup'; readonly kind: 'nextUp' }
	| {
			readonly id: `latest:${string}`;
			readonly kind: 'latest';
			readonly view: BaseItemDto;
	  };

export type HomeSectionKind = HomeSectionSpec['kind'];

/** Limites de la référence quand la rangée défile (`enableOverflow` toujours vrai). */
export const HOME_LIMITS = {
	resume: 12,
	nextUp: 24,
	latest: 16,
	latestMusic: 30
} as const;

export const HOME_FIELDS = {
	resume: ['PrimaryImageAspectRatio', 'Overview'],
	nextUp: ['PrimaryImageAspectRatio', 'DateCreated', 'Path', 'MediaSourceCount', 'Overview'],
	latest: ['PrimaryImageAspectRatio', 'Path', 'Overview']
} as const;

export const HOME_IMAGE_TYPES = ['Primary', 'Backdrop', 'Thumb'] as const;

/** Types de vues exclus des « derniers ajouts » (`recentlyAdded.ts`). */
export const LATEST_EXCLUDED_COLLECTION_TYPES: readonly string[] = [
	'playlists',
	'livetv',
	'boxsets',
	'channels',
	'folders'
];

/** Vues pour lesquelles le serveur peut rendre des derniers ajouts. */
export function selectLatestViews(
	views: readonly BaseItemDto[],
	latestItemsExcludes: readonly string[] = []
): BaseItemDto[] {
	return views.filter((view) => {
		if (!view.Id || latestItemsExcludes.includes(view.Id)) return false;
		if (view.CollectionType && LATEST_EXCLUDED_COLLECTION_TYPES.includes(view.CollectionType)) {
			return false;
		}
		return true;
	});
}

function sectionSpec(type: HomeSectionType, views: readonly BaseItemDto[]): HomeSectionSpec[] {
	switch (type) {
		case 'smalllibrarytiles':
			return [{ id: 'smalllibrarytiles', kind: 'libraryTiles' }];
		case 'librarybuttons':
			return [{ id: 'librarybuttons', kind: 'libraryButtons' }];
		case 'resume':
			return [{ id: 'resume', kind: 'resume', mediaType: 'Video' }];
		case 'resumeaudio':
			return [{ id: 'resumeaudio', kind: 'resume', mediaType: 'Audio' }];
		case 'resumebook':
			return [{ id: 'resumebook', kind: 'resume', mediaType: 'Book' }];
		case 'nextup':
			return [{ id: 'nextup', kind: 'nextUp' }];
		case 'latestmedia':
			return selectLatestViews(views).map((view) => ({
				id: `latest:${view.Id}`,
				kind: 'latest' as const,
				view
			}));
		// `none`, Live TV et enregistrements actifs : rien à charger en M2.
		default:
			return [];
	}
}

export interface ResolveHomeSectionsOptions {
	readonly prefs: SectionPrefs;
	readonly views: readonly BaseItemDto[];
	readonly layout?: LayoutMode;
	readonly latestItemsExcludes?: readonly string[];
}

export function readHomeSectionTypes(prefs: SectionPrefs): HomeSectionType[] {
	const types: HomeSectionType[] = [];

	for (let index = 0; index < DEFAULT_HOME_SECTIONS.length; index += 1) {
		const value = prefs.get(homeSectionPref(index)) as HomeSectionType | 'folders';
		// `getAllSectionsToShow` ramène `folders` à la première section par défaut.
		types.push(value === 'folders' ? DEFAULT_HOME_SECTIONS[0] : value);
	}

	return types;
}

export function resolveHomeSections(options: ResolveHomeSectionsOptions): HomeSectionSpec[] {
	const views = options.views;
	const sections = readHomeSectionTypes(options.prefs)
		.flatMap((type) => sectionSpec(type, views))
		.filter((section) => section.kind !== 'latest' || section.view.Id);

	if (options.latestItemsExcludes?.length) {
		const excluded = new Set(options.latestItemsExcludes);
		return filterLatest(sections, excluded, views, options);
	}

	// Le mode TV garantit au moins une section de bibliothèques visible.
	if (options.layout === 'tv') {
		const hasLibrarySection = sections.some(
			(section) => section.kind === 'libraryTiles' || section.kind === 'libraryButtons'
		);
		if (!hasLibrarySection) {
			return [{ id: 'smalllibrarytiles', kind: 'libraryTiles' }, ...sections];
		}
	}

	return sections;
}

function filterLatest(
	sections: HomeSectionSpec[],
	excluded: ReadonlySet<string>,
	views: readonly BaseItemDto[],
	options: ResolveHomeSectionsOptions
): HomeSectionSpec[] {
	const eligible = new Set(selectLatestViews(views, [...excluded]).map((view) => view.Id));
	const filtered = sections.filter(
		(section) => section.kind !== 'latest' || eligible.has(section.view.Id)
	);

	if (options.layout === 'tv') {
		const hasLibrarySection = filtered.some(
			(section) => section.kind === 'libraryTiles' || section.kind === 'libraryButtons'
		);
		if (!hasLibrarySection) {
			return [{ id: 'smalllibrarytiles', kind: 'libraryTiles' }, ...filtered];
		}
	}

	return filtered;
}

/**
 * Href « tout voir » d'une rangée, quand la vue correspond à une grille de
 * bibliothèque. La référence affiche un chevron sur chaque section ; ici seules
 * les sections « derniers ajouts » ont une destination (les reprises et l'à-suivre
 * n'en ont pas). La musique est exclue : `#/music` n'applique pas `topParentId`.
 */
const COLLECTION_GRID_ROUTES: Readonly<Record<string, string>> = {
	movies: 'movies',
	tvshows: 'tv',
	books: 'books',
	homevideos: 'homevideos',
	boxsets: 'boxsets',
	playlists: 'playlists',
	musicvideos: 'musicvideos'
};

export function sectionHref(spec: HomeSectionSpec): string | null {
	if (spec.kind !== 'latest' || !spec.view.Id) return null;

	const collectionType = spec.view.CollectionType;
	const route = collectionType ? COLLECTION_GRID_ROUTES[collectionType] : undefined;
	if (!route || !collectionType) return null;

	const params = new URLSearchParams({
		topParentId: spec.view.Id,
		collectionType
	});
	return `#/${route}?${params.toString()}`;
}

/** `toIsoDateOnlyString` de la référence : date locale décalée puis ISO UTC. */
export function nextUpCutoff(now: Date, days: number): string {
	const oldest = new Date(now.getTime());
	oldest.setDate(oldest.getDate() - days);
	return oldest.toISOString().slice(0, 10);
}

export function resumeRequest(
	userId: string,
	mediaType: ResumeMediaType
): LibraryApiGetResumeItemsRequest {
	return {
		userId,
		limit: HOME_LIMITS.resume,
		fields: [...HOME_FIELDS.resume],
		imageTypeLimit: 1,
		enableImageTypes: [...HOME_IMAGE_TYPES],
		enableTotalRecordCount: false,
		mediaTypes: [mediaType]
	};
}

export interface NextUpOptions {
	readonly now: Date;
	readonly maxDays: number;
	readonly enableRewatching: boolean;
}

export function nextUpRequest(
	userId: string,
	options: NextUpOptions
): ShowApiGetNextUpRequest {
	return {
		userId,
		limit: HOME_LIMITS.nextUp,
		fields: [...HOME_FIELDS.nextUp],
		imageTypeLimit: 1,
		enableImageTypes: [...HOME_IMAGE_TYPES],
		enableTotalRecordCount: false,
		nextUpDateCutoff: nextUpCutoff(options.now, options.maxDays),
		enableResumable: false,
		enableRewatching: options.enableRewatching
	};
}

export function latestRequest(
	userId: string,
	view: BaseItemDto
): LibraryApiGetLatestMediaRequest {
	return {
		userId,
		parentId: view.Id ?? undefined,
		limit: view.CollectionType === 'music' ? HOME_LIMITS.latestMusic : HOME_LIMITS.latest,
		fields: [...HOME_FIELDS.latest],
		imageTypeLimit: 1,
		enableImageTypes: [...HOME_IMAGE_TYPES]
	};
}

/** Clé du titre de section, résolue par `t()` au rendu. */
export function sectionTitle(
	spec: HomeSectionSpec
): { readonly key: string; readonly params?: readonly string[] } {
	switch (spec.kind) {
		case 'libraryTiles':
		case 'libraryButtons':
			return { key: 'HeaderMyMedia' };
		case 'resume':
			if (spec.mediaType === 'Audio') return { key: 'HeaderContinueListening' };
			if (spec.mediaType === 'Book') return { key: 'HeaderContinueReading' };
			return { key: 'HeaderContinueWatching' };
		case 'nextUp':
			return { key: 'NextUp' };
		case 'latest':
			return { key: 'LatestFromLibrary', params: [spec.view.Name ?? ''] };
	}
}
