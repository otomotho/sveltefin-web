// Formats localisés des valeurs d'interface.
//
// - nombres et dates : `Intl.*` avec la locale courante ;
// - durées : unités localisées (`1 hr 2 min`, `1 h 2 min`) ;
// - tailles : binaires `KiB/MiB/GiB` comme `getReadableSize` de la référence, ou décimales
//   localisées (`Go` en français, `GB` en anglais) ;
// - notes : une décimale, séparateur de la locale (`7,5` / `7.5`).

import { FALLBACK_LOCALE } from './locales.js';
import type { FormatDateOptions, FormatNumberOptions, FormatSizeOptions } from './types.js';

const BINARY_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'] as const;
const DECIMAL_UNITS = [
	'byte',
	'kilobyte',
	'megabyte',
	'gigabyte',
	'terabyte',
	'petabyte',
	'exabyte'
] as const;

export function formatNumber(
	value: number,
	locale: string = FALLBACK_LOCALE,
	options?: FormatNumberOptions
): string {
	return new Intl.NumberFormat(locale, options).format(value);
}

export function formatDate(
	value: Date | number | string,
	locale: string = FALLBACK_LOCALE,
	options?: FormatDateOptions
): string {
	const date = value instanceof Date ? value : new Date(value);
	return new Intl.DateTimeFormat(locale, options).format(date);
}

function formatUnit(
	value: number,
	unit: Intl.NumberFormatOptions['unit'],
	locale: string,
	style: 'short' | 'long'
): string {
	return new Intl.NumberFormat(locale, {
		style: 'unit',
		unit,
		unitDisplay: style === 'long' ? 'long' : 'short'
	}).format(value);
}

/** Durée en secondes → « 1 h 2 min 3 s » / « 1 hr 2 min 3 sec ». */
export function formatDuration(
	seconds: number,
	locale: string = FALLBACK_LOCALE,
	style: 'short' | 'long' = 'short'
): string {
	if (!Number.isFinite(seconds)) return formatUnit(0, 'second', locale, style);

	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;

	const parts: string[] = [];
	if (hours > 0) parts.push(formatUnit(hours, 'hour', locale, style));
	if (minutes > 0) parts.push(formatUnit(minutes, 'minute', locale, style));
	if (rest > 0 || parts.length === 0) parts.push(formatUnit(rest, 'second', locale, style));

	return parts.join(' ');
}

/** Octets → taille lisible. Binaire par défaut, comme la référence (`GiB`). */
export function formatSize(
	bytes: number,
	locale: string = FALLBACK_LOCALE,
	{ binary = true, precision = 1 }: FormatSizeOptions = {}
): string {
	if (!Number.isFinite(bytes) || bytes <= 0) {
		return binary
			? `0 ${BINARY_UNITS[0]}`
			: new Intl.NumberFormat(locale, {
					style: 'unit',
					unit: DECIMAL_UNITS[0],
					unitDisplay: 'short'
				}).format(0);
	}

	const base = binary ? 1024 : 1000;
	const units = binary ? BINARY_UNITS : DECIMAL_UNITS;
	let exponent = Math.max(
		0,
		Math.min(Math.floor(Math.log(bytes) / Math.log(base)), units.length - 1)
	);
	let value = bytes / base ** exponent;

	if (value >= base && exponent < units.length - 1) {
		exponent += 1;
		value = bytes / base ** exponent;
	}

	if (binary) {
		return `${formatNumber(value, locale, { maximumFractionDigits: precision })} ${BINARY_UNITS[exponent]}`;
	}

	return new Intl.NumberFormat(locale, {
		style: 'unit',
		unit: DECIMAL_UNITS[exponent],
		unitDisplay: 'short',
		maximumFractionDigits: precision
	}).format(value);
}

/** Note utilisateur (0–10) → une décimale avec le séparateur local. */
export function formatRating(value: number, locale: string = FALLBACK_LOCALE): string {
	return new Intl.NumberFormat(locale, {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1
	}).format(value);
}
