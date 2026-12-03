/**
 * Modèle et formats de l'écran des tâches planifiées.
 *
 * Les repères viennent de la référence (`jellyfin-web@6d967b1`) :
 * `utils/tasks.ts` pour le regroupement, `utils/edit.ts` pour les libellés de
 * déclencheurs et `constants/intervalDurations.ts` pour les intervalles proposés.
 * Aucun tick n'est inventé : 1 s = 10 000 000 ticks côté Jellyfin.
 */
import type {
	DayOfWeek,
	TaskCompletionStatus,
	TaskInfo,
	TaskState,
	TaskTriggerInfo,
	TaskTriggerInfoType
} from '../api/index.js';

export const TICKS_PER_MILLISECOND = 10_000;
export const TICKS_PER_SECOND = 10_000_000;
export const TICKS_PER_HOUR = 36_000_000_000;
export const TICKS_PER_DAY = 864_000_000_000;

/** Intervalles de la référence (`intervalDurations.ts`). */
export const INTERVAL_DURATIONS: readonly number[] = [
	9_000_000_000, // 15 minutes
	18_000_000_000, // 30 minutes
	27_000_000_000, // 45 minutes
	36_000_000_000, // 1 heure
	72_000_000_000, // 2 heures
	108_000_000_000, // 3 heures
	144_000_000_000, // 4 heures
	216_000_000_000, // 6 heures
	288_000_000_000, // 8 heures
	432_000_000_000, // 12 heures
	864_000_000_000 // 24 heures
];

export type Translate = (key: string, params?: readonly (string | number)[]) => string;

export interface TaskCategoryGroup {
	readonly category: string;
	readonly tasks: readonly TaskInfo[];
}

export interface SelectOption {
	readonly value: number;
	readonly label: string;
}

const DAY_KEYS: Readonly<Record<string, string>> = {
	Sunday: 'Sunday',
	Monday: 'Monday',
	Tuesday: 'Tuesday',
	Wednesday: 'Wednesday',
	Thursday: 'Thursday',
	Friday: 'Friday',
	Saturday: 'Saturday'
};

/** Catégories triées, puis tâches triées par nom, comme `utils/tasks.ts`. */
export function groupTasksByCategory(tasks: readonly TaskInfo[]): readonly TaskCategoryGroup[] {
	const groups = new Map<string, TaskInfo[]>();

	for (const task of tasks) {
		const category = task.Category?.trim() || '';
		const bucket = groups.get(category);
		if (bucket) bucket.push(task);
		else groups.set(category, [task]);
	}

	return [...groups.entries()]
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([category, entries]) => ({
			category,
			tasks: [...entries].sort((left, right) =>
				(left.Name ?? '').localeCompare(right.Name ?? '')
			)
		}));
}

/** `Cancelling` est encore une exécution : le serveur peut refuser l'arrêt. */
export function isTaskActive(task: TaskInfo | null | undefined): boolean {
	return task?.State === 'Running' || task?.State === 'Cancelling';
}

export function taskStateKey(state: TaskState | undefined): string {	switch (state) {
		case 'Running':
			return 'App.AdminTaskStateRunning';
		case 'Cancelling':
			return 'App.AdminTaskStateCancelling';
		default:
			return 'App.AdminTaskStateIdle';
	}
}

export function completionStatusKey(status: TaskCompletionStatus | undefined): string | null {
	switch (status) {
		case 'Completed':
			return 'App.AdminTaskCompleted';
		case 'Failed':
			return 'LabelFailed';
		case 'Cancelled':
			return 'LabelCancelled';
		case 'Aborted':
			return 'LabelAbortedByServerShutdown';
		default:
			return null;
	}
}

/** Heure locale d'un instant de la journée exprimé en ticks. */
export function formatTimeOfDay(ticks: number, locale: string): string {
	const midnight = new Date();
	midnight.setHours(0, 0, 0, 0);
	const date = new Date(midnight.getTime() + ticks / TICKS_PER_MILLISECOND);

	return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** « il y a 2 jours », « hier », « à l'instant » — suffixe localisé. */
export function formatRelativeTime(
	value: string | number | Date,
	now: number,
	locale: string
): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	const deltaSeconds = Math.round((date.getTime() - now) / 1_000);
	const absolute = Math.abs(deltaSeconds);
	const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

	if (absolute < 60) return formatter.format(deltaSeconds, 'second');
	if (absolute < 3_600) return formatter.format(Math.round(deltaSeconds / 60), 'minute');
	if (absolute < 86_400) return formatter.format(Math.round(deltaSeconds / 3_600), 'hour');

	return formatter.format(Math.round(deltaSeconds / 86_400), 'day');
}

/** Durée d'exécution en secondes, ou `null` quand les bornes manquent. */
export function executionDurationSeconds(
	start: string | undefined,
	end: string | undefined
): number | null {
	if (!start || !end) return null;
	const startDate = new Date(start);
	const endDate = new Date(end);
	if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null;

	return Math.max(0, (endDate.getTime() - startDate.getTime()) / 1_000);
}

/** Libellé d'un intervalle, aligné sur `getIntervalTriggerTime` de la référence. */
export function formatInterval(ticks: number, t: Translate): string {
	const hours = ticks / TICKS_PER_HOUR;

	if (hours === 0.25) return t('EveryXMinutes', ['15']);
	if (hours === 0.5) return t('EveryXMinutes', ['30']);
	if (hours === 0.75) return t('EveryXMinutes', ['45']);
	if (hours === 1) return t('EveryHour');

	return t('EveryXHours', [String(hours)]);
}

export function formatTrigger(trigger: TaskTriggerInfo, locale: string, t: Translate): string {
	switch (trigger.Type) {
		case 'DailyTrigger':
			return t('DailyAt', [formatTimeOfDay(trigger.TimeOfDayTicks ?? 0, locale)]);
		case 'WeeklyTrigger': {
			const dayKey = trigger.DayOfWeek ? DAY_KEYS[trigger.DayOfWeek] : undefined;
			const day = dayKey ? t(dayKey) : '';
			return t('WeeklyAt', [day, formatTimeOfDay(trigger.TimeOfDayTicks ?? 0, locale)]);
		}
		case 'IntervalTrigger':
			return formatInterval(trigger.IntervalTicks ?? 0, t);
		case 'StartupTrigger':
			return t('OnApplicationStartup');
		default:
			return trigger.Type ?? t('App.AdminTaskTriggerFallback');
	}
}

/** Limite d'exécution affichée sous le déclencheur, comme `TaskTriggerCell.tsx`. */
export function formatTimeLimit(trigger: TaskTriggerInfo, t: Translate): string | null {
	if (!trigger.MaxRuntimeTicks) return null;

	const hours = trigger.MaxRuntimeTicks / TICKS_PER_HOUR;
	return hours === 1
		? t('ValueTimeLimitSingleHour')
		: t('ValueTimeLimitMultiHour', [String(hours)]);
}

/** Options du sélecteur d'heure : toutes les 15 minutes sur 24 h (référence). */
export function timeOfDayOptions(locale: string): readonly SelectOption[] {
	const options: SelectOption[] = [];

	for (let milliseconds = 0; milliseconds < 86_400_000; milliseconds += 900_000) {
		options.push({
			value: milliseconds * TICKS_PER_MILLISECOND,
			label: formatTimeOfDay(milliseconds * TICKS_PER_MILLISECOND, locale)
		});
	}

	return options;
}

/** Options d'intervalle proposées par la référence. */
export function intervalOptions(t: Translate): readonly SelectOption[] {
	return INTERVAL_DURATIONS.map((ticks) => ({ value: ticks, label: formatInterval(ticks, t) }));
}

export function dayOfWeekOptions(t: Translate): readonly { value: DayOfWeek; label: string }[] {
	return (Object.keys(DAY_KEYS) as DayOfWeek[]).map((value) => ({
		value,
		label: t(DAY_KEYS[value] ?? value)
	}));
}

export function triggerTypeKey(type: TaskTriggerInfoType): string {
	switch (type) {
		case 'DailyTrigger':
			return 'OptionDaily';
		case 'WeeklyTrigger':
			return 'OptionWeekly';
		case 'IntervalTrigger':
			return 'OptionOnInterval';
		default:
			return 'OnApplicationStartup';
	}
}

/** Résumé affiché sous le nom : état courant ou dernier passage. */
export interface TaskSummary {
	readonly statusKey: string | null;
	readonly lastRun: string | null;
	readonly duration: string | null;
}

export function taskSummary(task: TaskInfo, locale: string, now: number): TaskSummary {
	const result = task.LastExecutionResult;

	if (!result?.StartTimeUtc || !result.EndTimeUtc) {
		return { statusKey: null, lastRun: null, duration: null };
	}

	return {
		statusKey: completionStatusKey(result.Status),
		lastRun: formatRelativeTime(result.StartTimeUtc, now, locale),
		duration: formatDurationSeconds(
			executionDurationSeconds(result.StartTimeUtc, result.EndTimeUtc),
			locale
		)
	};
}

function formatDurationSeconds(seconds: number | null, locale: string): string | null {
	if (seconds === null) return null;

	const total = Math.max(0, Math.round(seconds));
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	const unit = (value: number, name: 'minute' | 'second') =>
		new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(value);

	if (minutes === 0) return unit(rest, 'second');
	return `${unit(minutes, 'minute')} ${unit(rest, 'second')}`;
}
