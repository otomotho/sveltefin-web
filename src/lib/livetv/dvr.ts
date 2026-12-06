/**
 * Onglets DVR de `#/livetv`, transposés de la référence
 * (`src/apps/legacy/controllers/livetv/livetvrecordings.js`,
 * `livetvschedule.js`, `livetvseriestimers.js`) :
 *
 * - **Enregistrements** : `GET /LiveTv/Recordings` (12 derniers, comme
 *   `latestRecordings`) ; un enregistrement en cours porte `Status=InProgress` ;
 * - **Programmations** : `GET /LiveTv/Timers?IsActive=false&IsScheduled=true`,
 *   groupés par jour comme `getTimersHtml` ;
 * - **Séries** : `GET /LiveTv/SeriesTimers` triés par nom.
 *
 * Les actions reprennent celles de la référence : `recordinghelper.js` pour
 * créer/annuler un minuteur, `deleteHelper.js` pour supprimer un
 * enregistrement (même `DELETE /Items/{id}`).
 */
import type {
	BaseItemDto,
	ItemFields,
	LiveTvApiGetRecordingsRequest,
	LiveTvApiGetSeriesTimersRequest,
	LiveTvApiGetTimersRequest,
	SeriesTimerInfoDto,
	TimerInfoDto
} from '../api/index.js';

const RECORDINGS_FIELDS: readonly ItemFields[] = ['CanDelete', 'PrimaryImageAspectRatio'];

/** `getLiveTvRecordings` de l'onglet « Enregistrements » (`livetvrecordings.js:74-80`). */
export function buildRecordingsRequest(userId: string): LiveTvApiGetRecordingsRequest {
	return {
		userId,
		limit: 12,
		fields: [...RECORDINGS_FIELDS],
		enableTotalRecordCount: false,
		enableImageTypes: ['Primary', 'Thumb', 'Backdrop']
	};
}

/** `getLiveTvTimers` de l'onglet « Programmations » (`livetvschedule.js:117-120`). */
export function buildTimersRequest(): LiveTvApiGetTimersRequest {
	return { isActive: false, isScheduled: true };
}

/** `getLiveTvSeriesTimers` de l'onglet « Séries » (`livetvseriestimers.js:39-42`). */
export function buildSeriesTimersRequest(): LiveTvApiGetSeriesTimersRequest {
	return {
		sortBy: 'SortName',
		sortOrder: 'Ascending'
	};
}

export interface RecordingGroups {
	/** Enregistrements en cours de capture (`Status=InProgress`). */
	readonly active: readonly BaseItemDto[];
	/** Enregistrements terminés (et ceux dont le statut n'est pas connu). */
	readonly completed: readonly BaseItemDto[];
}

/**
 * Sépare la liste `latest` en en cours / terminés. Le serveur renvoie déjà les
 * deux dans `/LiveTv/Recordings` (la référence les affiche en « actifs » dans
 * l'onglet Programmations, ici ils restent avec les enregistrements).
 */
export function splitRecordings(items: readonly BaseItemDto[]): RecordingGroups {
	const active: BaseItemDto[] = [];
	const completed: BaseItemDto[] = [];
	for (const item of items) {
		if (item.Status === 'InProgress') active.push(item);
		else completed.push(item);
	}
	return { active, completed };
}

export interface TimerGroup {
	/** Clé stable de groupe : `yyyy-mm-dd` local, ou `anytime`. */
	readonly key: string;
	/** Libellé affiché, vide pour un minuteur sans date lisible. */
	readonly label: string;
	readonly items: readonly TimerInfoDto[];
}

/**
 * Regroupe les minuteurs par jour de début, comme `getTimersHtml` de la
 * référence (`livetvcomponents.js:24-58`). Un minuteur sans `StartDate` reste
 * dans un groupe sans titre (jamais un titre nu).
 */
export function groupTimersByDay(
	items: readonly TimerInfoDto[],
	locale: string
): readonly TimerGroup[] {
	const groups: { key: string; label: string; items: TimerInfoDto[] }[] = [];

	for (const item of items) {
		const start = item.StartDate ? new Date(item.StartDate) : null;
		const valid = start !== null && Number.isFinite(start.getTime());
		const key = valid
			? `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`
			: 'anytime';
		const label = valid ? formatTimerDay(start, locale) : '';

		const current = groups.at(-1);
		if (current && current.key === key) current.items.push(item);
		else groups.push({ key, label, items: [item] });
	}

	return groups;
}

/** « jeudi 4 décembre » : en-tête de groupe de `getTimersHtml`. */
export function formatTimerDay(date: Date, locale: string): string {
	return new Intl.DateTimeFormat(locale, {
		weekday: 'long',
		month: 'short',
		day: 'numeric'
	}).format(date);
}

/** Heure de début d'un minuteur de série, ou `Anytime` quand elle est libre. */
export function seriesTimerTime(
	timer: SeriesTimerInfoDto,
	locale: string,
	anytimeLabel: string
): string {
	if (timer.RecordAnyTime) return anytimeLabel;
	if (!timer.StartDate) return '';
	const start = new Date(timer.StartDate);
	if (!Number.isFinite(start.getTime())) return '';
	return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(start);
}

/** Chaîne d'un minuteur de série, ou le libellé générique quand elle est libre. */
export function seriesTimerChannel(
	timer: SeriesTimerInfoDto,
	allChannelsLabel: string,
	oneChannelLabel: string
): string {
	if (timer.RecordAnyChannel) return allChannelsLabel;
	return timer.ChannelName?.trim() || oneChannelLabel;
}
