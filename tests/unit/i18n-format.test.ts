import { afterEach, describe, expect, it } from 'bun:test';

import {
	createI18nStore,
	formatDate,
	formatDuration,
	formatNumber,
	formatRating,
	formatSize,
	setI18nStore
} from '#lib/i18n/index.js';

afterEach(() => {
	setI18nStore(null);
});

describe('nombres et dates', () => {
	it('formate les nombres selon la locale', () => {
		expect(formatNumber(1234.5, 'en')).toBe('1,234.5');
		expect(formatNumber(1234.5, 'fr')).toBe(new Intl.NumberFormat('fr').format(1234.5));
	});

	it('formate les dates selon la locale, en UTC', () => {
		const date = new Date(Date.UTC(2024, 0, 2));
		const english = formatDate(date, 'en', { dateStyle: 'medium', timeZone: 'UTC' });
		const french = formatDate(date, 'fr', { dateStyle: 'medium', timeZone: 'UTC' });

		expect(english).toContain('2024');
		expect(french).toContain('2024');
		expect(french).not.toBe(english);
	});

	it('utilise la locale du store par défaut', async () => {
		const store = createI18nStore();
		await store.setLocale('fr');

		expect(store.formatNumber(1234.5)).toBe(new Intl.NumberFormat('fr').format(1234.5));
		expect(store.formatDate(new Date(Date.UTC(2024, 0, 2)), { timeZone: 'UTC' })).toBe(
			new Intl.DateTimeFormat('fr', { timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 2)))
		);
	});
});

describe('durées', () => {
	it('rend heures, minutes et secondes avec les unités localisées', () => {
		expect(formatDuration(3723, 'en')).toContain('1 hr');
		expect(formatDuration(3723, 'en')).toContain('2 min');
		expect(formatDuration(3723, 'en')).toContain('3 sec');
		expect(formatDuration(3723, 'fr')).toMatch(/1\s?h/);
	});

	it('omet les unités nulles et gère zéro', () => {
		expect(formatDuration(90, 'en')).toBe('1 min 30 sec');
		expect(formatDuration(0, 'en')).toBe('0 sec');
	});
});

describe('tailles', () => {
	it('utilise les unités binaires de la référence (GiB)', () => {
		expect(formatSize(1024 ** 3, 'en')).toBe('1 GiB');
		expect(formatSize(1536, 'fr')).toBe('1,5 KiB');
		expect(formatSize(5, 'en')).toBe('5 B');
	});

	it('propose des unités décimales localisées (Go/GB)', () => {
		expect(formatSize(1000 ** 3, 'fr', { binary: false })).toMatch(/^1\sGo$/);
		expect(formatSize(1000 ** 3, 'en', { binary: false })).toBe('1 GB');
		expect(formatSize(1.5 * 1000 ** 3, 'fr', { binary: false })).toMatch(/^1,5\sGo$/);
	});
});

describe('notes', () => {
	it('affiche une note sur une décimale, séparateur local', () => {
		expect(formatRating(7.5, 'en')).toBe('7.5');
		expect(formatRating(7.5, 'fr')).toBe('7,5');
		expect(formatRating(8, 'fr')).toBe('8,0');
	});
});
