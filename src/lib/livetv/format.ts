/** Formats horaires du guide Live TV (heure locale du navigateur). */

export function formatClock(date: Date, locale: string): string {
	return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Plage horaire d'un programme, vide si les dates sont illisibles. */
export function formatProgramRange(
	program: { readonly StartDate?: string | null; readonly EndDate?: string | null },
	locale: string
): string {
	if (!program.StartDate || !program.EndDate) return '';

	const start = new Date(program.StartDate);
	const end = new Date(program.EndDate);
	if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return '';

	return `${formatClock(start, locale)} – ${formatClock(end, locale)}`;
}

/** Libellé court d'un onglet de jour : « mer. 3 ». */
export function formatDayTab(date: Date, locale: string): string {
	const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
	return `${weekday} ${new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(date)}`;
}

/** Libellé long pour l'en-tête du guide. */
export function formatDayLong(date: Date, locale: string): string {
	return new Intl.DateTimeFormat(locale, {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	}).format(date);
}
