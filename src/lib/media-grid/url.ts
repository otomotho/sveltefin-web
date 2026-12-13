/**
 * État des grilles de bibliothèque dans le hash (`#/movies?…`).
 *
 * Le format retenu est une projection directe de la requête `getItems` de la
 * référence, pour qu’un lien partagé se relise sans heuristique :
 *
 * - `sortBy` répété (`sortBy=DateCreated&sortBy=SortName`) ;
 * - `sortOrder=Ascending|Descending` ;
 * - `filters` répété, valeur `clé:valeur` (`filters=genres:Action`,
 *   `filters=years:1999`) ; une valeur vide marque explicitement « aucun
 *   filtre » pour qu’un rechargement ne ravive pas la préférence ;
 * - `startIndex` (origine de la dernière page chargée) ;
 * - `topParentId` / `collectionType` conservés comme dans la référence.
 *
 * Les paramètres inconnus sont préservés : le hash reste partageable et les
 * autres écrans ne perdent rien.
 */
import type { ItemSortBy, SortOrder } from '../api/index.js';
import {
	MEDIA_GRID_FILTER_KEYS,
	type MediaGridFilterKey,
	type MediaGridFilters
} from './filters.js';

export interface MediaGridUrlState {
	readonly sortBy: ItemSortBy[] | null;
	readonly sortOrder: SortOrder | null;
	readonly filters: MediaGridFilters;
	/** Vrai si `filters` est présent, même vide : le choix explicite prime sur la préférence. */
	readonly hasFilterParam: boolean;
	readonly startIndex: number;
	/** Filtre alphabétique (`NameStartsWith`) ; `null` = aucun. */
	readonly nameStartsWith: string | null;
	readonly topParentId: string | null;
	readonly collectionType: string | null;
}

export interface MediaGridUrlChanges {
	sortBy?: readonly string[] | null;
	sortOrder?: SortOrder | null;
	filters?: MediaGridFilters;
	hasFilterParam?: boolean;
	startIndex?: number;
	nameStartsWith?: string | null;
	topParentId?: string | null;
	collectionType?: string | null;
}

/** Clé d’URL → champ de `MediaGridFilters`. */
const FILTER_URL_KEYS: Readonly<Record<string, MediaGridFilterKey>> = {
	genres: 'Genres',
	years: 'Years',
	officialRatings: 'OfficialRatings',
	tags: 'Tags',
	videoBasic: 'VideoBasicFilter',
	videoTypes: 'VideoTypes',
	status: 'Status',
	studioIds: 'StudioIds',
	personIds: 'PersonIds',
	audioLanguages: 'AudioLanguages',
	subtitleLanguages: 'SubtitleLanguages',
	seriesStatus: 'SeriesStatus'
};

const FILTER_TO_URL_KEY = new Map<MediaGridFilterKey, string>(
	MEDIA_GRID_FILTER_KEYS.map((key) => [
		key,
		Object.entries(FILTER_URL_KEYS).find(([, value]) => value === key)?.[0] ?? key
	])
);

function splitHash(hash: string): { path: string; params: URLSearchParams } {
	const queryIndex = hash.indexOf('?');
	const path = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash;
	return {
		path,
		params: new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : '')
	};
}

function joinHash(path: string, params: URLSearchParams): string {
	const query = params.toString();
	return query.length > 0 ? `${path}?${query}` : path;
}

function parseFilterValue(value: string): [MediaGridFilterKey, string | number] | null {
	if (value.length === 0) return null;
	const separator = value.indexOf(':');
	if (separator <= 0) return null;

	const urlKey = value.slice(0, separator);
	const key = FILTER_URL_KEYS[urlKey];
	if (!key) return null;

	const raw = value.slice(separator + 1);
	if (raw.length === 0) return null;

	if (key === 'Years') {
		const year = Number.parseInt(raw, 10);
		return Number.isFinite(year) ? [key, year] : null;
	}

	return [key, raw];
}

function appendFilterValue(
	filters: MediaGridFilters,
	key: MediaGridFilterKey,
	value: string | number
): void {
	const list = (filters[key] ?? []) as (string | number)[];
	if (list.includes(value)) return;
	list.push(value);
	// Le cast rétablit le type précis de chaque champ (string[] ou number[]).
	(filters as Record<string, unknown[]>)[key] = list;
}

/**
 * Normalise une sélection alphabétique : une lettre A-Z ou `#` (chiffres et
 * symboles). Toute autre valeur est ignorée (`null`) plutôt que relayée au
 * serveur.
 */
export function normalizeNameStartsWith(value: string | null | undefined): string | null {
	if (!value) return null;
	const raw = value.trim();
	if (raw.length !== 1) return null;
	if (raw === '#') return raw;
	return /[a-z]/i.test(raw) ? raw.toUpperCase() : null;
}

export function parseMediaGridUrlState(hash: string): MediaGridUrlState {
	const { params } = splitHash(hash);
	const sortBy = params
		.getAll('sortBy')
		.flatMap((value) => value.split(','))
		.filter((value) => value.length > 0) as ItemSortBy[];
	const rawOrder = params.get('sortOrder');
	const sortOrder: SortOrder | null =
		rawOrder === 'Ascending' || rawOrder === 'Descending' ? rawOrder : null;

	const filters: MediaGridFilters = {};
	const hasFilterParam = params.has('filters');
	for (const value of params.getAll('filters')) {
		const parsed = parseFilterValue(value);
		if (parsed) appendFilterValue(filters, parsed[0], parsed[1]);
	}

	const rawStart = Number.parseInt(params.get('startIndex') ?? '', 10);
	const startIndex = Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;

	return {
		sortBy: sortBy.length > 0 ? sortBy : null,
		sortOrder,
		filters,
		hasFilterParam,
		startIndex,
		nameStartsWith: normalizeNameStartsWith(params.get('nameStartsWith')),
		topParentId: params.get('topParentId'),
		collectionType: params.get('collectionType')
	};
}

/** Écrit les champs fournis ; les autres paramètres du hash restent intacts. */
export function setMediaGridUrlState(hash: string, changes: MediaGridUrlChanges): string {
	const { path, params } = splitHash(hash);

	if (changes.sortBy !== undefined) {
		params.delete('sortBy');
		for (const value of changes.sortBy ?? []) params.append('sortBy', value);
	}

	if (changes.sortOrder !== undefined) {
		if (changes.sortOrder) params.set('sortOrder', changes.sortOrder);
		else params.delete('sortOrder');
	}

	if (changes.filters !== undefined) {
		params.delete('filters');
		let written = 0;
		for (const key of MEDIA_GRID_FILTER_KEYS) {
			const values = changes.filters[key] as readonly (string | number)[] | undefined;
			if (!values) continue;
			const urlKey = FILTER_TO_URL_KEY.get(key) ?? key;
			for (const value of values) {
				params.append('filters', `${urlKey}:${value}`);
				written += 1;
			}
		}
		if (written === 0 && changes.hasFilterParam !== false) params.append('filters', '');
	}

	if (changes.startIndex !== undefined) {
		params.set('startIndex', String(changes.startIndex));
	}

	if (changes.nameStartsWith !== undefined) {
		const alpha = normalizeNameStartsWith(changes.nameStartsWith);
		if (alpha) params.set('nameStartsWith', alpha);
		else params.delete('nameStartsWith');
	}

	if (changes.topParentId !== undefined) {
		if (changes.topParentId) params.set('topParentId', changes.topParentId);
		else params.delete('topParentId');
	}

	if (changes.collectionType !== undefined) {
		if (changes.collectionType) params.set('collectionType', changes.collectionType);
		else params.delete('collectionType');
	}

	return joinHash(path, params);
}
