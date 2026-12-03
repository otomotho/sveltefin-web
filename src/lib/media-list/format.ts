/**
 * Formats de la vue liste.
 *
 * La durée reprend `datetime.getDisplayRunningTime` de la référence
 * (`h:mm:ss` ou `m:ss`), sans dépendre du format localisé des nombres : les
 * colonnes numériques doivent rester tabulaires et stables.
 */
import { getI18nStore } from '#lib/i18n/runtime.js';

const TICKS_PER_HOUR = 36_000_000_000;
const TICKS_PER_MINUTE = 600_000_000;
const TICKS_PER_SECOND = 10_000_000;

function padded(value: number): string {
	return String(value).padStart(2, '0');
}

/** Durée `RunTimeTicks` → `h:mm:ss` / `m:ss`, ou chaîne vide si inconnue. */
export function formatRuntimeTicks(ticks: number | null | undefined): string {
	if (typeof ticks !== 'number' || !Number.isFinite(ticks) || ticks < 0) return '';

	let rest = Math.floor(ticks);
	const hours = Math.floor(rest / TICKS_PER_HOUR);
	rest -= hours * TICKS_PER_HOUR;
	const minutes = Math.floor(rest / TICKS_PER_MINUTE);
	rest -= minutes * TICKS_PER_MINUTE;
	const seconds = Math.floor(rest / TICKS_PER_SECOND);

	if (hours > 0) return `${hours}:${padded(minutes)}:${padded(seconds)}`;
	return `${minutes}:${padded(seconds)}`;
}

/** `DateCreated` ISO → date courte de la locale, ou chaîne vide si absente/invalide. */
export function formatAddedDate(value: string | null | undefined): string {
	if (!value) return '';

	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	try {
		return getI18nStore().formatDate(date, { dateStyle: 'short' });
	} catch {
		return '';
	}
}
