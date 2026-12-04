import { afterEach, describe, expect, it } from 'bun:test';

import { installPolyfills } from '../../src/lib/polyfills';

// Polyfills de la cible basse (ADR-0012) : chaque fonction est testée avec sa
// native supprimée, comme sur un navigateur qui ne l'a pas. Les descripteurs
// d'origine sont restaurés après chaque test, jamais seulement en fin de fichier.
const natives = {
	at: Object.getOwnPropertyDescriptor(Array.prototype, 'at'),
	hasOwn: Object.getOwnPropertyDescriptor(Object, 'hasOwn'),
	replaceAll: Object.getOwnPropertyDescriptor(String.prototype, 'replaceAll'),
	matchAll: Object.getOwnPropertyDescriptor(String.prototype, 'matchAll'),
	allSettled: Object.getOwnPropertyDescriptor(Promise, 'allSettled')
};

function drop(owner: object, key: string): void {
	delete (owner as Record<string, unknown>)[key];
}

function removeNatives(): void {
	drop(Array.prototype, 'at');
	drop(Object, 'hasOwn');
	drop(String.prototype, 'replaceAll');
	drop(String.prototype, 'matchAll');
	drop(Promise, 'allSettled');
}

function restoreNatives(): void {
	const restore = (owner: object, key: string, descriptor: PropertyDescriptor | undefined) => {
		if (descriptor) Object.defineProperty(owner, key, descriptor);
	};
	restore(Array.prototype, 'at', natives.at);
	restore(Object, 'hasOwn', natives.hasOwn);
	restore(String.prototype, 'replaceAll', natives.replaceAll);
	restore(String.prototype, 'matchAll', natives.matchAll);
	restore(Promise, 'allSettled', natives.allSettled);
}

afterEach(() => {
	restoreNatives();
});

describe('polyfills — noyau ES2019', () => {
	it('Array.prototype.at accepte les index négatifs et hors bornes', () => {
		removeNatives();
		installPolyfills();

		expect([1, 2, 3].at(-1)).toBe(3);
		expect([1, 2, 3].at(0)).toBe(1);
		expect([1, 2, 3].at(-4)).toBeUndefined();
		expect([1, 2, 3].at(3)).toBeUndefined();
		expect([].at(-1)).toBeUndefined();
	});

	it('Object.hasOwn ne confond pas propriété propre et prototype', () => {
		removeNatives();
		installPolyfills();

		const value = Object.create({ inherited: true }) as Record<string, unknown>;
		value.own = 1;
		expect(Object.hasOwn(value, 'own')).toBe(true);
		expect(Object.hasOwn(value, 'inherited')).toBe(false);
		expect(() => Object.hasOwn(null as never, 'x')).toThrow(TypeError);
	});

	it('String.prototype.replaceAll remplace toutes les occurrences', () => {
		removeNatives();
		installPolyfills();

		expect('a-b-c'.replaceAll('-', '_')).toBe('a_b_c');
		expect('a-b-c'.replaceAll('-', () => '+')).toBe('a+b+c');
		expect('abc'.replaceAll('', '-')).toBe('-a-b-c-');
		expect('a.b'.replaceAll('.', '[$&]')).toBe('a[.]b');
		expect('aac'.replaceAll('a', '$&$&')).toBe('aaaac');
		expect(() => 'abc'.replaceAll(/b/, 'x')).toThrow(TypeError);
	});

	it('Promise.allSettled expose les deux états sans rejeter', async () => {
		removeNatives();
		installPolyfills();

		const results = await Promise.allSettled([
			Promise.resolve(1),
			Promise.reject(new Error('boom')),
			2
		]);

		expect(results).toEqual([
			{ status: 'fulfilled', value: 1 },
			{ status: 'rejected', reason: new Error('boom') },
			{ status: 'fulfilled', value: 2 }
		]);
	});

	it('String.prototype.matchAll énumère les correspondances globales', () => {
		removeNatives();
		installPolyfills();

		const matches = [...'a1b2'.matchAll(/([a-z])(\d)/g)];
		expect(matches.map((match) => match[0])).toEqual(['a1', 'b2']);
		expect(matches[0].index).toBe(0);
		expect(matches[0][1]).toBe('a');
		expect(() => 'abc'.matchAll(/b/)).toThrow(TypeError);
	});

	it('ne remplace jamais une implémentation native', () => {
		const nativeAt = Array.prototype.at;

		installPolyfills();

		expect(Array.prototype.at).toBe(nativeAt);
	});
});
