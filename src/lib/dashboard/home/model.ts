/**
 * Modèle de l'accueil du dashboard (issue 155).
 *
 * La référence (`jellyfin-web@6d967b1`) est `routes/index.tsx` et
 * `components/widgets/*` : sessions live (`features/sessions`), compteurs
 * (`features/metrics`), tâches en cours (`features/tasks`), journal d'activité
 * (`features/activity`) et chemins (`features/storage`). Ce module reprend les
 * règles de présentation sans recopier le JSX de la référence.
 */
import type {
	ActivityLogEntry,
	ItemCounts,
	SessionInfoDto,
	SystemStorageDto,
	TaskInfo
} from '#lib/api/index.js';

/** Fenêtre d'activité de la référence (`filterSessions.ts`). */
export const MIN_SESSION_ACTIVE_MS = 95_000;

/** Délai imposé par `DeviceCard` de la référence (`TimeoutMs: 5000`). */
export const SESSION_MESSAGE_TIMEOUT_MS = 5_000;

/** 1 seconde = 10 000 000 ticks Jellyfin. */
export const TICKS_PER_SECOND = 10_000_000;

export type LiveSessionState = 'playing' | 'paused' | 'idle';
export type DeviceGlyph = 'phone' | 'tablet' | 'tv' | 'desktop';

export interface LiveSession {
	readonly id: string;
	readonly userName: string;
	readonly deviceName: string;
	readonly clientLabel: string;
	readonly glyph: DeviceGlyph;
	readonly mediaTitle: string;
	readonly mediaSubtitle: string;
	readonly state: LiveSessionState;
	readonly progressPercent: number | null;
	readonly positionLabel: string;
	readonly durationLabel: string;
	readonly canMessage: boolean;
	readonly canStop: boolean;
}

const STATE_RANK: Readonly<Record<LiveSessionState, number>> = {
	playing: 0,
	paused: 1,
	idle: 2
};

function parseDate(value: string | undefined): number | null {
	if (!value) return null;
	const parsed = Date.parse(value);
	return Number.isNaN(parsed) ? null : parsed;
}

/** Sessions récentes et rattachées à un média ou à un utilisateur. */
export function filterSessions(
	sessions: readonly SessionInfoDto[] = [],
	nowMs: number = Date.now()
): readonly SessionInfoDto[] {
	const minimum = nowMs - MIN_SESSION_ACTIVE_MS;

	return sessions.filter((session) => {
		const lastActivity = parseDate(session.LastActivityDate);
		if (lastActivity === null) return false;
		if (lastActivity < minimum) return false;

		return Boolean(session.NowPlayingItem || session.UserId);
	});
}

export function sessionState(session: SessionInfoDto): LiveSessionState {
	if (!session.NowPlayingItem) return 'idle';
	return session.PlayState?.IsPaused ? 'paused' : 'playing';
}

/** Progression en pourcentage entier, bornée à [0, 100] ; `null` si inconnue. */
export function progressPercent(session: SessionInfoDto): number | null {
	const position = session.PlayState?.PositionTicks;
	const duration = session.NowPlayingItem?.RunTimeTicks;

	if (position === null || position === undefined || !duration || duration <= 0) return null;

	return Math.min(100, Math.max(0, Math.round((position / duration) * 100)));
}

/** Durée `h:mm:ss` ou `m:ss`, chiffres tabulaires côté composant. */
export function formatTicks(ticks: number | null | undefined): string {
	if (ticks === null || ticks === undefined || !Number.isFinite(ticks)) return '';

	const totalSeconds = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
	const hours = Math.floor(totalSeconds / 3_600);
	const minutes = Math.floor((totalSeconds % 3_600) / 60);
	const seconds = totalSeconds % 60;
	const pad = (value: number) => String(value).padStart(2, '0');

	return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

function mediaTitle(session: SessionInfoDto): string {
	const item = session.NowPlayingItem;
	return item?.Name ?? item?.SeriesName ?? item?.Album ?? '';
}

function mediaSubtitle(session: SessionInfoDto): string {
	const item = session.NowPlayingItem;
	if (!item) return '';

	const parts = [
		item.SeriesName ?? item.Album ?? item.Artists?.[0],
		item.ProductionYear ? String(item.ProductionYear) : undefined
	].filter((part): part is string => Boolean(part));

	return parts.join(' · ');
}

/** Pictogramme générique choisi d'après le type d'appareil de la session. */
export function deviceGlyph(session: SessionInfoDto): DeviceGlyph {
	switch (session.DeviceType) {
		case 'Mobile':
		case 'Phone':
			return 'phone';
		case 'Tablet':
			return 'tablet';
		case 'TV':
			return 'tv';
		default:
			return 'desktop';
	}
}

export function toLiveSession(session: SessionInfoDto): LiveSession {
	const state = sessionState(session);
	const canControl = Boolean(session.ServerId) && session.SupportsRemoteControl === true;

	return {
		id: session.Id ?? session.DeviceId ?? '',
		userName: session.UserName ?? '',
		deviceName: session.DeviceName ?? '',
		clientLabel: [session.Client, session.ApplicationVersion].filter(Boolean).join(' '),
		glyph: deviceGlyph(session),
		mediaTitle: mediaTitle(session),
		mediaSubtitle: mediaSubtitle(session),
		state,
		progressPercent: progressPercent(session),
		positionLabel: formatTicks(session.PlayState?.PositionTicks),
		durationLabel: formatTicks(session.NowPlayingItem?.RunTimeTicks),
		canMessage: canControl,
		canStop: canControl && state !== 'idle'
	};
}

/** Filtre, normalise puis trie : lecture, pause, connectées, puis nom. */
export function buildLiveSessions(
	sessions: readonly SessionInfoDto[] = [],
	nowMs: number = Date.now()
): readonly LiveSession[] {
	return filterSessions(sessions, nowMs)
		.map(toLiveSession)
		.sort(
			(left, right) =>
				STATE_RANK[left.state] - STATE_RANK[right.state] ||
				left.userName.localeCompare(right.userName) ||
				left.id.localeCompare(right.id)
		);
}

/** Tâches effectivement en cours (`State === 'Running'`, comme la référence). */
export function runningTasks(tasks: readonly TaskInfo[] = []): readonly TaskInfo[] {
	return tasks.filter((task) => task.State === 'Running');
}

/** Progression entière bornée à [0, 100] ; `null` hors exécution ou sans valeur. */
export function taskPercent(task: TaskInfo | null | undefined): number | null {
	if (task?.State !== 'Running') return null;

	const progress = task.CurrentProgressPercentage;
	if (progress === null || progress === undefined || !Number.isFinite(progress)) return null;
	return Math.min(100, Math.max(0, Math.round(progress)));
}

export type ItemMetricIcon =
	| 'movie'
	| 'tv'
	| 'music'
	| 'music-video'
	| 'book'
	| 'collection';

export interface ItemMetric {
	readonly labelKey: string;
	readonly value: number;
}

export interface ItemMetricCard {
	readonly id: string;
	readonly icon: ItemMetricIcon;
	readonly metrics: readonly ItemMetric[];
}

function count(value: number | undefined): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Six cartes de compteurs, dans l'ordre de la référence. Les zéros restent
 * affichés : un serveur neuf doit montrer ses compteurs vides, pas une grille
 * absente.
 */
export function itemCountCards(counts: ItemCounts): readonly ItemMetricCard[] {
	return [
		{ id: 'movies', icon: 'movie', metrics: [{ labelKey: 'Movies', value: count(counts.MovieCount) }] },
		{
			id: 'shows',
			icon: 'tv',
			metrics: [
				{ labelKey: 'Series', value: count(counts.SeriesCount) },
				{ labelKey: 'Episodes', value: count(counts.EpisodeCount) }
			]
		},
		{
			id: 'music',
			icon: 'music',
			metrics: [
				{ labelKey: 'Albums', value: count(counts.AlbumCount) },
				{ labelKey: 'Songs', value: count(counts.SongCount) }
			]
		},
		{
			id: 'music-videos',
			icon: 'music-video',
			metrics: [{ labelKey: 'MusicVideos', value: count(counts.MusicVideoCount) }]
		},
		{ id: 'books', icon: 'book', metrics: [{ labelKey: 'Books', value: count(counts.BookCount) }] },
		{
			id: 'collections',
			icon: 'collection',
			metrics: [{ labelKey: 'Collections', value: count(counts.BoxSetCount) }]
		}
	];
}

export interface ServerPath {
	readonly id: string;
	readonly labelKey: string;
	readonly path: string;
	readonly usedSpace: number | undefined;
	readonly freeSpace: number | undefined;
	readonly usedPercent: number | null;
}

interface PathDefinition {
	readonly id: string;
	readonly labelKey: string;
	readonly folder: keyof Omit<SystemStorageDto, 'Libraries'>;
}

/** Ordre et libellés de `ServerPathWidget` dans la référence. */
const PATH_DEFINITIONS: readonly PathDefinition[] = [
	{ id: 'cache', labelKey: 'LabelCache', folder: 'CacheFolder' },
	{ id: 'image-cache', labelKey: 'LabelImageCache', folder: 'ImageCacheFolder' },
	{ id: 'program-data', labelKey: 'LabelProgramData', folder: 'ProgramDataFolder' },
	{ id: 'logs', labelKey: 'LabelLogs', folder: 'LogFolder' },
	{ id: 'metadata', labelKey: 'LabelMetadata', folder: 'InternalMetadataFolder' },
	{ id: 'transcodes', labelKey: 'LabelTranscodes', folder: 'TranscodingTempFolder' },
	{ id: 'web', labelKey: 'LabelWeb', folder: 'WebFolder' }
];

function usedPercentage(used: number | undefined, free: number | undefined): number | null {
	if (used === undefined || free === undefined || used < 0 || free < 0) return null;
	const total = used + free;
	if (total <= 0) return null;
	return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}

export function serverPaths(storage: SystemStorageDto | null | undefined): readonly ServerPath[] {
	if (!storage) return [];

	return PATH_DEFINITIONS.flatMap((definition) => {
		const folder = storage[definition.folder];
		const path = folder?.Path?.trim();
		if (!path) return [];

		const used = folder.UsedSpace === undefined ? undefined : folder.UsedSpace;
		const free = folder.FreeSpace === undefined ? undefined : folder.FreeSpace;

		return [
			{
				id: definition.id,
				labelKey: definition.labelKey,
				path,
				usedSpace: used,
				freeSpace: free,
				usedPercent: usedPercentage(used, free)
			}
		];
	});
}

function relativeUnit(deltaSeconds: number): Intl.RelativeTimeFormatUnit {
	const absolute = Math.abs(deltaSeconds);
	if (absolute < 60) return 'second';
	if (absolute < 3_600) return 'minute';
	if (absolute < 86_400) return 'hour';
	return 'day';
}

function unitSeconds(unit: Intl.RelativeTimeFormatUnit): number {
	switch (unit) {
		case 'second':
			return 1;
		case 'minute':
			return 60;
		case 'hour':
			return 3_600;
		default:
			return 86_400;
	}
}

/**
 * Date relative de la référence (`formatRelative`), en `Intl` : « il y a
 * 3 heures », « hier »… Au-delà de 7 jours, date médium + heure courte.
 */
export function formatRelativeDate(
	value: string | undefined,
	locale: string,
	nowMs: number = Date.now()
): string {
	const parsed = parseDate(value);
	if (parsed === null) return '';

	const deltaSeconds = (parsed - nowMs) / 1_000;
	if (Math.abs(deltaSeconds) > 7 * 86_400) {
		return new Intl.DateTimeFormat(locale, {
			dateStyle: 'medium',
			timeStyle: 'short'
		}).format(new Date(parsed));
	}

	const unit = relativeUnit(deltaSeconds);
	const amount = Math.round(deltaSeconds / unitSeconds(unit));

	return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(amount, unit);
}

/** Entrée d'aperçu du journal : nom, date relative et aperçu facultatif. */
export interface ActivityPreview {
	readonly id: string;
	readonly name: string;
	readonly date: string;
	readonly overview: string;
	readonly tone: 'info' | 'warning' | 'error' | 'neutral';
}

function toneOf(severity: string | undefined): ActivityPreview['tone'] {
	switch (severity) {
		case 'Warning':
			return 'warning';
		case 'Error':
		case 'Critical':
			return 'error';
		case 'Information':
			return 'info';
		default:
			return 'neutral';
	}
}

export function toActivityPreviews(
	entries: readonly ActivityLogEntry[] = [],
	locale: string,
	nowMs: number = Date.now()
): readonly ActivityPreview[] {
	return entries.map((entry, index) => ({
		id: String(entry.Id ?? `entry-${index}`),
		name: entry.Name ?? '',
		date: formatRelativeDate(entry.Date ?? undefined, locale, nowMs),
		overview: entry.ShortOverview ?? '',
		tone: toneOf(entry.Severity)
	}));
}
