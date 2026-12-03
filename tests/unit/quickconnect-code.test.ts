import { describe, expect, it } from 'bun:test';

import {
	QUICK_CONNECT_CODE_LENGTH,
	formatCode,
	isCompleteCode,
	normalizeCode,
	spellCode
} from '#lib/quickconnect/code.js';

describe('code de connexion rapide', () => {
	it('ne conserve que les chiffres, dans la limite de six', () => {
		expect(normalizeCode(' 48-29 13 ')).toBe('482913');
		expect(normalizeCode('4829137')).toBe('482913');
		expect(normalizeCode('abc')).toBe('');
		expect(QUICK_CONNECT_CODE_LENGTH).toBe(6);
	});

	it('reconnaît un code complet', () => {
		expect(isCompleteCode('482913')).toBe(true);
		expect(isCompleteCode('48291')).toBe(false);
		expect(isCompleteCode('4829130')).toBe(false);
	});

	it('affiche le code groupé et l’annonce chiffre par chiffre', () => {
		expect(formatCode('482913')).toBe('482 913');
		expect(spellCode('482913')).toBe('4 8 2 9 1 3');
		// Une saisie partielle ne produit jamais de groupe tronqué bancal.
		expect(formatCode('4829')).toBe('4829');
	});
});
