/**
 * Modèle de l'écran `#/dashboard/activity` (#55) : journal d'activité.
 *
 * La référence (`jellyfin-web@6d967b1`) est `routes/activity/index.tsx` +
 * `features/activity` : table paginée de `getLogEntries`, vue Tout / Utilisateur
 * / Système portée par `?useractivity=`, tri par défaut date décroissante, et
 * filtres de colonne strictement ceux de la table.
 */
import {
	ActivityLogSortBy,
	LogLevel,
	SortOrder,
	type ActivityLogEntry,
	type SystemApiGetLogEntriesRequest
} from '#lib/api/index.js';

/** Taille de page de la référence (`DEFAULT_PAGE_SIZE`). */
export const ACTIVITY_PAGE_SIZE = 25;

export type ActivityView = 'all' | 'user' | 'system';
export type ActivitySortId = 'date' | 'severity' | 'name' | 'type';

export interface ActivitySort {
	readonly id: ActivitySortId;
	readonly descending: boolean;
}

export interface ActivityFilters {
	readonly name: string;
	readonly type: string;
	readonly overview: string;
	readonly username: string;
	readonly severity: LogLevel | '';
	readonly minDate: string;
	readonly maxDate: string;
}

export interface ActivityLogState {
	readonly view: ActivityView;
	readonly pageIndex: number;
	readonly sort: ActivitySort;
	readonly filters: ActivityFilters;
}

/** Valeurs proposées par `useLogEntries` pour la sévérité. */
export const ACTIVITY_LOG_LEVELS: readonly LogLevel[] = Object.values(LogLevel);

/**
 * `getActivityView` de la référence : absent → tout, `true` → utilisateur,
 * toute autre valeur (dont `false`) → système.
 */
export function parseActivityView(value: string | null | undefined): ActivityView {
	if (value === null || value === undefined) return 'all';
	return value === 'true' ? 'user' : 'system';
}

/** Lien partageable d'une vue ; `Tout` n'ajoute aucun paramètre. */
export function activityViewHref(view: ActivityView): string {
	if (view === 'user') return '#/dashboard/activity?useractivity=true';
	if (view === 'system') return '#/dashboard/activity?useractivity=false';
	return '#/dashboard/activity';
}

export function sortByFor(id: ActivitySortId): ActivityLogSortBy {
	switch (id) {
		case 'severity':
			return ActivityLogSortBy.LogSeverity;
		case 'name':
			return ActivityLogSortBy.Name;
		case 'type':
			return ActivityLogSortBy.Type;
		default:
			return ActivityLogSortBy.DateCreated;
	}
}

function filled(value: string): string | undefined {
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Paramètres de `getLogEntries`, alignés sur `activityParams` de la référence.
 * `SearchTerm` n'existe ni dans le SDK ni dans la référence : il n'est pas envoyé.
 */
export function buildLogEntriesQuery(state: ActivityLogState): SystemApiGetLogEntriesRequest {
	const name = filled(state.filters.name);
	const type = filled(state.filters.type);
	const overview = filled(state.filters.overview);
	const username = filled(state.filters.username);

	return {
		startIndex: state.pageIndex * ACTIVITY_PAGE_SIZE,
		limit: ACTIVITY_PAGE_SIZE,
		...(state.view !== 'all' ? { hasUserId: state.view === 'user' } : {}),
		...(name ? { name } : {}),
		...(type ? { type } : {}),
		...(overview ? { shortOverview: overview } : {}),
		...(username ? { username } : {}),
		...(state.filters.severity !== '' ? { severity: state.filters.severity } : {}),
		...(state.filters.minDate ? { minDate: state.filters.minDate } : {}),
		...(state.filters.maxDate ? { maxDate: state.filters.maxDate } : {}),
		sortBy: [sortByFor(state.sort.id)],
		sortOrder: [state.sort.descending ? SortOrder.Descending : SortOrder.Ascending]
	};
}

/** Couleur de `getLogLevelColor` : information / warning / error. */
export function logLevelTone(level: LogLevel | undefined): 'info' | 'warning' | 'error' | 'neutral' {
	switch (level) {
		case LogLevel.Warning:
			return 'warning';
		case LogLevel.Error:
		case LogLevel.Critical:
			return 'error';
		case LogLevel.Information:
			return 'info';
		default:
			return 'neutral';
	}
}

/** Clé de traduction Weblate (`LogLevel.*`). */
export function logLevelKey(level: LogLevel | undefined): string {
	return `LogLevel.${level ?? LogLevel.Information}`;
}

type OverviewEntry = Pick<ActivityLogEntry, 'ShortOverview' | 'Overview'>;

/** Aperçu affiché : court en priorité, sinon complet. */
export function overviewText(entry: OverviewEntry): string {
	return entry.ShortOverview ?? entry.Overview ?? '';
}

/** Synopsis complet à déplier seulement s'il apporte une information différente. */
export function expandedOverview(entry: OverviewEntry): string | null {
	const full = entry.Overview?.trim();
	if (!full) return null;
	if (!entry.ShortOverview) return null;
	return full === entry.ShortOverview.trim() ? null : full;
}

/** Bornes affichées de la page courante (1-based, vides quand il n'y a rien). */
export function pageRange(
	startIndex: number,
	count: number,
	total: number
): { readonly start: number; readonly end: number } {
	if (count <= 0) return { start: 0, end: 0 };
	return { start: startIndex + 1, end: Math.min(startIndex + count, total) };
}

/** Date `Pp` de la référence, en `Intl` : date moyenne + heure courte. */
export function formatActivityDate(value: string | undefined, locale: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short'
	}).format(date);
}

/** Initiale de l'avatar (la référence sert une image ; nous restons sans CDN). */
export function userInitial(name: string | undefined): string {
	const initial = name?.trim().charAt(0);
	return initial ? initial.toLocaleUpperCase() : '?';
}
