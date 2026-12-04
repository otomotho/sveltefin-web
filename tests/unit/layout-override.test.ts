import { describe, expect, it } from 'bun:test';

import {
	appliesTelevisionStyling,
	parseLayoutOverride,
	resolveLayoutMode,
	TV_MIN_WIDTH
} from '#lib/layout/detect.js';

describe('forçage du layout par paramètre', () => {
	it('lit `layout` dans la query string', () => {
		expect(parseLayoutOverride('?layout=tv')).toBe('tv');
		expect(parseLayoutOverride('?foo=1&layout=desktop')).toBe('desktop');
		expect(parseLayoutOverride('?layout=mobile')).toBe('mobile');
	});

	it('ignore une valeur absente ou inconnue', () => {
		expect(parseLayoutOverride('')).toBeNull();
		expect(parseLayoutOverride('?foo=1')).toBeNull();
		expect(parseLayoutOverride('?layout=')).toBeNull();
		expect(parseLayoutOverride('?layout=tablet')).toBeNull();
	});

	it('le forçage l’emporte sur la taille et le user-agent', () => {
		expect(resolveLayoutMode(TV_MIN_WIDTH, '', 'mobile')).toBe('mobile');
		expect(resolveLayoutMode(390, 'Mozilla/5.0 (SMART-TV)', 'desktop')).toBe('desktop');
		expect(resolveLayoutMode(1440, '', 'tv')).toBe('tv');
	});

	it('sans forçage, la détection existante fait foi', () => {
		expect(resolveLayoutMode(390, '', null)).toBe('mobile');
		expect(resolveLayoutMode(1440, '', null)).toBe('desktop');
		expect(resolveLayoutMode(TV_MIN_WIDTH, '', null)).toBe('tv');
	});
});

describe('présentation TV', () => {
	it('exige un vrai signal TV, pas seulement une fenêtre de 1920 px', () => {
		expect(appliesTelevisionStyling('tv', 'Mozilla/5.0 (Macintosh)')).toBe(false);
		expect(appliesTelevisionStyling('tv', 'Mozilla/5.0 (SMART-TV) tv')).toBe(true);
		expect(appliesTelevisionStyling('tv', '', 'tv')).toBe(true);
		expect(appliesTelevisionStyling('tv', '', null, true)).toBe(true);
		expect(appliesTelevisionStyling('desktop', 'Mozilla/5.0 (SMART-TV) tv')).toBe(false);
	});
});
