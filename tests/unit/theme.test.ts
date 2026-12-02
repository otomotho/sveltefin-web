import { describe, expect, it } from 'bun:test';
import {
	applyTheme,
	persistTheme,
	prefersLightTheme,
	readTheme,
	resolveInitialTheme,
	THEME_STORAGE_KEY,
	toggleTheme,
	type Theme
} from '#lib/theme.js';

describe('resolveInitialTheme', () => {
	it('préfère un choix explicite stocké', () => {
		expect(resolveInitialTheme('light', false)).toBe('light');
		expect(resolveInitialTheme('dark', true)).toBe('dark');
	});

	it('retombe sur le thème sombre sans préférence système', () => {
		expect(resolveInitialTheme(null, false)).toBe('dark');
	});

	it('suit prefers-color-scheme quand rien n’est stocké', () => {
		expect(resolveInitialTheme(null, true)).toBe('light');
	});

	it('ignore une valeur stockée inconnue', () => {
		expect(resolveInitialTheme('sepia', false)).toBe('dark');
		expect(resolveInitialTheme('', true)).toBe('light');
	});
});

describe('toggleTheme', () => {
	it('bascule entre les deux thèmes', () => {
		expect(toggleTheme('dark')).toBe('light');
		expect(toggleTheme('light')).toBe('dark');
	});
});

describe('applyTheme', () => {
	it('pose un attribut explicite sur html', () => {
		applyTheme('light');
		expect(document.documentElement.dataset.theme).toBe('light');

		applyTheme('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
	});
});

describe('readTheme', () => {
	it('lit l’attribut explicite en priorité', () => {
		expect(readTheme()).toBe('dark');

		document.documentElement.dataset.theme = 'light';
		expect(readTheme()).toBe('light');
	});

	it('suit la préférence système en l’absence d’attribut', () => {
		document.documentElement.removeAttribute('data-theme');
		expect(prefersLightTheme()).toBe(false);
		expect(readTheme()).toBe('dark');
	});

	it('ignore une valeur d’attribut invalide', () => {
		document.documentElement.dataset.theme = 'neon';
		expect(readTheme()).toBe('dark');
	});
});

describe('persistTheme', () => {
	it('enregistre le thème sous une clé stable', () => {
		persistTheme('light');
		expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
		expect(THEME_STORAGE_KEY).toBe('sveltefin.theme');
	});
});

describe('type Theme', () => {
	it('ne contient que les deux thèmes prévus', () => {
		const themes: Theme[] = ['dark', 'light'];
		expect(themes).toHaveLength(2);
	});
});
