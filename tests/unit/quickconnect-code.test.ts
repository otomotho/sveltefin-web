import { describe, expect, it } from 'bun:test';

import {
	QUICK_CONNECT_CODE_LENGTH,
	isCompleteCode,
	normalizeCode
} from '#lib/quickconnect/code.js';

describe('code de connexion rapide', () => {
	it('normalise la saisie : espaces ignorés, chiffres seuls, six au plus', () => {
		// Le code est recopié depuis un autre écran : espaces, tirets et
		// espaces insécables arrivent, et la saisie peut dépasser six chiffres.
		expect(normalizeCode(' 482 913 ')).toBe('482913');
		expect(normalizeCode('482\u00a0913')).toBe('482913');
		expect(normalizeCode('48-29-13')).toBe('482913');
		expect(normalizeCode('4829137')).toBe('482913');
		expect(normalizeCode('abc')).toBe('');
		expect(QUICK_CONNECT_CODE_LENGTH).toBe(6);
	});

	it('reconnaît un code complet à six chiffres', () => {
		expect(isCompleteCode('482913')).toBe(true);
		expect(isCompleteCode('48291')).toBe(false);
		expect(isCompleteCode('4829130')).toBe(false);
		expect(isCompleteCode('')).toBe(false);
	});
});
