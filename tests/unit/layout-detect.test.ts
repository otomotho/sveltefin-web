import { describe, expect, it } from 'bun:test';

import {
	MOBILE_MAX_WIDTH,
	TV_MIN_WIDTH,
	detectLayoutMode,
	isTelevisionUserAgent
} from '#lib/layout/detect.js';

describe('détection de layout', () => {
	it('classe les petits écrans en mobile', () => {
		expect(detectLayoutMode(390, '')).toBe('mobile');
		expect(detectLayoutMode(MOBILE_MAX_WIDTH, '')).toBe('mobile');
	});

	it('classe les écrans intermédiaires en desktop', () => {
		expect(detectLayoutMode(MOBILE_MAX_WIDTH + 1, '')).toBe('desktop');
		expect(detectLayoutMode(1440, '')).toBe('desktop');
		expect(detectLayoutMode(TV_MIN_WIDTH - 1, '')).toBe('desktop');
	});

	it('classe les très grands écrans en tv', () => {
		expect(detectLayoutMode(TV_MIN_WIDTH, '')).toBe('tv');
		expect(detectLayoutMode(1920, '')).toBe('tv');
	});

	it('reconnaît les user-agents TV de la référence', () => {
		const userAgents = [
			'Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) tv',
			'Mozilla/5.0 (VIERA)',
			'Mozilla/5.0 (TitanOS)',
			'Mozilla/5.0 (NetCast)',
			'Mozilla/5.0 (Web0S)'
		];

		for (const userAgent of userAgents) {
			expect(isTelevisionUserAgent(userAgent), userAgent).toBe(true);
			expect(detectLayoutMode(390, userAgent), userAgent).toBe('tv');
		}
	});

	it('exclut le navigateur Oculus du mode TV malgré « tv » dans l’UA', () => {
		expect(isTelevisionUserAgent('Mozilla/5.0 (OculusBrowser) tv')).toBe(false);
		expect(detectLayoutMode(1920, 'Mozilla/5.0 (OculusBrowser) tv')).toBe('tv');
	});

	it('ignore les user-agents de bureau et mobiles ordinaires', () => {
		expect(isTelevisionUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(false);
		expect(isTelevisionUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(
			false
		);
	});
});
