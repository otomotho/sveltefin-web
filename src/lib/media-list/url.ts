/**
 * État de `#/list` dans le hash, au même format que les grilles (#29) :
 * `sortBy` répété, `sortOrder`, `filters=clé:valeur`, `startIndex`.
 *
 * S'y ajoutent les paramètres propres à la navigation par dossiers
 * (`parentId`, `type`) et la bascule d'affichage (`view=list|grid`). Les
 * paramètres inconnus restent préservés : le hash demeure partageable.
 */
import type { ItemSortBy, SortOrder } from '../api/index.js';
import type { MediaGridFilters } from '../media-grid/filters.js';
import {
	parseMediaGridUrlState,
	setMediaGridUrlState,
	type MediaGridUrlChanges
} from '../media-grid/url.js';

export type MediaListViewMode = 'list' | 'grid';

export interface MediaListUrlState {
	readonly parentId: string | null;
	readonly type: string | null;
	readonly view: MediaListViewMode | null;
	readonly sortBy: ItemSortBy[] | null;
	readonly sortOrder: SortOrder | null;
	readonly filters: MediaGridFilters;
	readonly hasFilterParam: boolean;
	readonly startIndex: number;
}

export interface MediaListUrlChanges extends MediaGridUrlChanges {
	parentId?: string | null;
	type?: string | null;
	view?: MediaListViewMode | null;
}

function readParam(hash: string, key: string): string | null {
	const queryIndex = hash.indexOf('?');
	if (queryIndex < 0) return null;
	return new URLSearchParams(hash.slice(queryIndex + 1)).get(key);
}

function writeParam(hash: string, key: string, value: string | null | undefined): string {
	if (value === undefined) return hash;

	const queryIndex = hash.indexOf('?');
	const path = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash;
	const params = new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : '');

	if (value === null) params.delete(key);
	else params.set(key, value);

	const query = params.toString();
	return query.length > 0 ? `${path}?${query}` : path;
}

export function parseMediaListUrlState(hash: string): MediaListUrlState {
	const { sortBy, sortOrder, filters, hasFilterParam, startIndex } =
		parseMediaGridUrlState(hash);
	const rawView = readParam(hash, 'view');

	return {
		parentId: readParam(hash, 'parentId'),
		type: readParam(hash, 'type'),
		view: rawView === 'grid' ? 'grid' : rawView === 'list' ? 'list' : null,
		sortBy,
		sortOrder,
		filters,
		hasFilterParam,
		startIndex
	};
}

export function setMediaListUrlState(hash: string, changes: MediaListUrlChanges): string {
	let next = setMediaGridUrlState(hash, changes);
	next = writeParam(next, 'parentId', changes.parentId);
	next = writeParam(next, 'type', changes.type);
	next = writeParam(next, 'view', changes.view);
	return next;
}
