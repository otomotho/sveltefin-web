/**
 * Fenêtre temporelle et indexation des programmes Live TV.
 *
 * La référence (`jellyfin-web@6d967b1`) borne le guide sur un jour plein :
 *
 * - `src/components/guide/guide.js:284-290` : le début est normalisé sur un
 *   créneau de 30 minutes, puis +1 s (`MinEndDate`) et +1 jour −2 s
 *   (`MaxStartDate`) pour éviter de ramener les programmes qui viennent de
 *   finir ou qui commencent à la fin de la grille ;
 * - `:330-347` : `MinEndDate` / `MaxStartDate`, tri `StartDate`, sans images
 *   ni total, et la liste exacte des chaînes ;
 * - `:262-270` : chaînes limitées à 500, `AddCurrentProgram: false` (le guide
 *   charge les programmes dans une seconde requête).
 *
 * Ces fonctions restent pures : elles ne parlent pas au serveur et ne lisent
 * pas l'horloge, ce qui rend les bornes testables à l'octet près.
 */
import type {
	BaseItemDto,
	GuideInfo,
	LiveTvApiGetLiveTvChannelsRequest,
	LiveTvApiGetLiveTvProgramsRequest
} from '../api/index.js';

export const GUIDE_CELL_MINUTES = 30;
export const GUIDE_DAY_MS = 86_400_000;
export const GUIDE_MAX_CHANNELS = 500;
const MAX_GUIDE_DAYS = 31;

export interface GuideWindow {
	/** Début normalisé sur le créneau, bornes incluses. */
	readonly start: Date;
	/** Fin de la grille (24 h après `start`). */
	readonly dayEnd: Date;
	readonly minEndDate: string;
	readonly maxStartDate: string;
}

export interface ProgramSlot {
	readonly left: number;
	readonly width: number;
}

/** Début du créneau de `cellMinutes` qui contient `date` (heure locale). */
export function normalizeGuideStart(date: Date, cellMinutes = GUIDE_CELL_MINUTES): Date {
	const normalized = new Date(date.getTime());
	normalized.setSeconds(0, 0);
	const minutes = normalized.getMinutes();
	normalized.setMinutes(minutes - (minutes % cellMinutes));
	return normalized;
}

/** Bornes exactes de la requête `getLiveTvPrograms` de la référence. */
export function guideWindow(date: Date, cellMinutes = GUIDE_CELL_MINUTES): GuideWindow {
	const start = normalizeGuideStart(date, cellMinutes);
	const dayEnd = new Date(start.getTime() + GUIDE_DAY_MS);

	return {
		start,
		dayEnd,
		minEndDate: new Date(start.getTime() + 1_000).toISOString(),
		maxStartDate: new Date(start.getTime() + GUIDE_DAY_MS - 2_000).toISOString()
	};
}

/** Requête des chaînes du guide : mêmes bornes et mêmes filtres que la référence. */
export function buildChannelsRequest(userId: string): LiveTvApiGetLiveTvChannelsRequest {
	return {
		userId,
		startIndex: 0,
		limit: GUIDE_MAX_CHANNELS,
		addCurrentProgram: false,
		enableUserData: false,
		enableImageTypes: ['Primary'],
		// La référence trie les favorites en tête par défaut.
		enableFavoriteSorting: true
	};
}

/** Requête des programmes d'une journée, pour les chaînes visibles. */
export function buildGuideProgramsRequest(options: {
	readonly userId: string;
	readonly channelIds: readonly string[];
	readonly start: Date;
}): LiveTvApiGetLiveTvProgramsRequest {
	const bounds = guideWindow(options.start);

	return {
		userId: options.userId,
		channelIds: [...options.channelIds],
		minEndDate: bounds.minEndDate,
		maxStartDate: bounds.maxStartDate,
		enableImages: false,
		imageTypeLimit: 1,
		sortBy: ['StartDate'],
		enableTotalRecordCount: false,
		enableUserData: false
	};
}

function startMs(program: BaseItemDto): number {
	return program.StartDate ? Date.parse(program.StartDate) : Number.NaN;
}

function endMs(program: BaseItemDto): number {
	return program.EndDate ? Date.parse(program.EndDate) : Number.NaN;
}

/** Programmes d'une chaîne, triés par début croissant (copie, entrée intacte). */
export function programsForChannel(
	programs: readonly BaseItemDto[],
	channelId: string
): BaseItemDto[] {
	return programs
		.filter((program) => program.ChannelId === channelId)
		.sort((left, right) => startMs(left) - startMs(right));
}

/** Programme en cours à `now` ; le plus récemment commencé gagne. */
export function currentProgram(
	programs: readonly BaseItemDto[],
	now = Date.now()
): BaseItemDto | null {
	let current: BaseItemDto | null = null;

	for (const program of programs) {
		const start = startMs(program);
		const end = endMs(program);
		if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
		if (start <= now && now < end && (!current || start > startMs(current))) {
			current = program;
		}
	}

	return current;
}

/** Premier programme qui commence après `now`. */
export function nextProgram(
	programs: readonly BaseItemDto[],
	now = Date.now()
): BaseItemDto | null {
	let next: BaseItemDto | null = null;

	for (const program of programs) {
		const start = startMs(program);
		if (!Number.isFinite(start) || start <= now) continue;
		if (!next || start < startMs(next)) next = program;
	}

	return next;
}

export function isAiring(program: BaseItemDto, now = Date.now()): boolean {
	const start = startMs(program);
	const end = endMs(program);
	return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
}

/**
 * Position d'un programme dans la grille, en pourcentage de la journée.
 * Les programmes qui débordent de la fenêtre sont rognés (la référence fait
 * de même dans `getChannelProgramsHtml`).
 */
export function programSlot(
	program: Pick<BaseItemDto, 'StartDate' | 'EndDate'>,
	windowStart: number,
	dayMs = GUIDE_DAY_MS
): ProgramSlot {
	const start = program.StartDate ? Date.parse(program.StartDate) : Number.NaN;
	const end = program.EndDate ? Date.parse(program.EndDate) : Number.NaN;
	const windowEnd = windowStart + dayMs;

	if (!Number.isFinite(start) || !Number.isFinite(end) || end <= windowStart || start >= windowEnd) {
		return { left: 0, width: 0 };
	}

	const clampedStart = Math.max(start, windowStart);
	const clampedEnd = Math.min(end, windowEnd);

	return {
		left: ((clampedStart - windowStart) / dayMs) * 100,
		width: ((clampedEnd - clampedStart) / dayMs) * 100
	};
}

function localMidnight(date: Date): Date {
	const midnight = new Date(date.getTime());
	midnight.setHours(0, 0, 0, 0);
	return midnight;
}

function parsedDate(value: string | null | undefined): Date | null {
	if (!value) return null;
	const parsed = new Date(value);
	return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/**
 * Jours proposés par le guide : bornes de `GuideInfo`, jamais avant
 * aujourd'hui (la référence fait `Math.max(today, start)`). Sans GuideInfo
 * (serveur ancien ou erreur), sept jours à partir d'aujourd'hui.
 */
export function guideDays(guideInfo: GuideInfo | null, now = new Date()): Date[] {
	const today = localMidnight(now);
	const infoStart = parsedDate(guideInfo?.StartDate);
	const infoEnd = parsedDate(guideInfo?.EndDate);

	const first = infoStart && localMidnight(infoStart) > today ? localMidnight(infoStart) : today;
	const last = infoEnd ? localMidnight(infoEnd) : new Date(today.getTime() + 6 * GUIDE_DAY_MS);

	const days: Date[] = [];
	for (
		let day = first;
		day <= last && days.length < MAX_GUIDE_DAYS;
		day = new Date(day.getTime() + GUIDE_DAY_MS)
	) {
		days.push(day);
	}

	if (days.length === 0) days.push(today);
	return days;
}

/** Même jour local (année, mois, jour). */
export function isSameDay(left: Date, right: Date): boolean {
	return (
		left.getFullYear() === right.getFullYear() &&
		left.getMonth() === right.getMonth() &&
		left.getDate() === right.getDate()
	);
}
