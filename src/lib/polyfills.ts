/**
 * Polyfills minimaux de la cible basse (ADR-0014).
 *
 * `build.target` est ES2019 pour les expressions (`?.`, `??` sont downlevelés) ;
 * les chunks restent des modules ES2020 (`import.meta`, `import()`), plancher
 * vérifié par `bun run es:check`. Les fonctions ci-dessous manquent encore à des
 * navigateurs qui comprennent cette syntaxe :
 *
 * - `Object.hasOwn` (ES2022, Chrome 93),
 * - `Array.prototype.at` (ES2022, Chrome 92),
 * - `String.prototype.replaceAll` (ES2021, Chrome 85),
 * - `Promise.allSettled` (ES2020, Chrome 76),
 * - `String.prototype.matchAll` (ES2020, Safari 12.1).
 *
 * Ce sont les seules utilisées par le code applicatif et absentes de la cible.
 * `Intl.DisplayNames` est déjà protégé par un `try/catch` dans
 * `DetailsTracks.svelte` (repli sur le code de langue) : pas de polyfill CLDR.
 * `structuredClone` n'apparaît que dans pdf.js, dont la version 6 exige un
 * navigateur moderne au-delà de cette cible (limite documentée dans l'ADR).
 *
 * Aucune fonction ne remplace une implémentation native. L'installation est
 * faite une seule fois par `hooks.client.ts`, avant le premier module applicatif.
 */

type SettledResult<T> =
	| { readonly status: 'fulfilled'; readonly value: Awaited<T> }
	| { readonly status: 'rejected'; readonly reason: unknown };

function define(target: object, key: string, value: unknown): void {
	Object.defineProperty(target, key, {
		configurable: true,
		writable: true,
		enumerable: false,
		value
	});
}

function has(target: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(target, key);
}

function arrayAt<T>(this: ArrayLike<T>, index: number): T | undefined {
	const length = this.length;
	let relative = Math.trunc(index) || 0;
	if (relative < 0) relative += length;
	return relative < 0 || relative >= length ? undefined : this[relative];
}

function objectHasOwn(target: object, key: PropertyKey): boolean {
	if (target === null || target === undefined) {
		throw new TypeError('Cannot convert undefined or null to object');
	}

	return Object.prototype.hasOwnProperty.call(Object(target), key);
}

function expandReplacement(
	template: string,
	matched: string,
	position: number,
	string: string
): string {
	return template.replace(/\$([$&`'])/g, (_, token: string) => {
		if (token === '$') return '$';
		if (token === '&') return matched;
		if (token === '`') return string.slice(0, position);
		return string.slice(position + matched.length);
	});
}

function stringReplaceAll(
	this: string,
	searchValue: string | RegExp,
	replaceValue: string | ((substring: string, ...args: unknown[]) => string)
): string {
	const string = String(this);

	if (searchValue instanceof RegExp) {
		if (!searchValue.global) {
			throw new TypeError('replaceAll must be called with a global RegExp');
		}
		return string.replace(searchValue, replaceValue as string);
	}

	const search = String(searchValue);
	const replacer = typeof replaceValue === 'function' ? replaceValue : null;
	const template = replacer ? '' : String(replaceValue);
	const expand = (matched: string, position: number): string =>
		replacer
			? replacer(matched, position, string)
			: expandReplacement(template, matched, position, string);

	if (search === '') {
		let result = expand('', 0);
		for (let index = 0; index < string.length; index += 1) {
			result += string[index] + expand('', index + 1);
		}
		return result;
	}

	let result = '';
	let position = 0;
	let found = string.indexOf(search, position);
	while (found !== -1) {
		result += string.slice(position, found) + expand(search, found);
		position = found + search.length;
		found = string.indexOf(search, position);
	}
	return result + string.slice(position);
}

function promiseAllSettled<T>(values: Iterable<T | PromiseLike<T>>): Promise<SettledResult<T>[]> {
	return Promise.all(
		Array.from(values, async (value): Promise<SettledResult<T>> => {
			try {
				return { status: 'fulfilled', value: await value };
			} catch (reason) {
				return { status: 'rejected', reason };
			}
		})
	);
}

function stringMatchAll(this: string, regexp: RegExp): IterableIterator<RegExpMatchArray> {
	if (!(regexp instanceof RegExp)) {
		throw new TypeError('matchAll must be called with a RegExp');
	}
	if (!regexp.global) {
		throw new TypeError('matchAll must be called with a global RegExp');
	}

	const string = String(this);
	const matcher = new RegExp(regexp.source, regexp.flags);

	// Générateur interne : les deux `TypeError` ci-dessus doivent être levées
	// **au moment de l'appel** (spec `String.prototype.matchAll`), pas au
	// premier `next()`.
	return (function* matches(): Generator<RegExpMatchArray> {
		let match = matcher.exec(string);
		while (match !== null) {
			yield match;
			if (match[0] === '') matcher.lastIndex += 1;
			match = matcher.exec(string);
		}
	})();
}

/** Installe les polyfills manquants sur les prototypes réels. Idempotent. */
export function installPolyfills(): void {
	const arrayPrototype = Array.prototype as unknown as Record<string, unknown>;
	if (!has(arrayPrototype, 'at')) define(arrayPrototype, 'at', arrayAt);

	const stringPrototype = String.prototype as unknown as Record<string, unknown>;
	if (!has(stringPrototype, 'replaceAll')) define(stringPrototype, 'replaceAll', stringReplaceAll);
	if (!has(stringPrototype, 'matchAll')) define(stringPrototype, 'matchAll', stringMatchAll);

	const objectConstructor = Object as unknown as Record<string, unknown>;
	if (!has(objectConstructor, 'hasOwn')) define(objectConstructor, 'hasOwn', objectHasOwn);

	const promiseConstructor = Promise as unknown as Record<string, unknown>;
	if (!has(promiseConstructor, 'allSettled')) {
		define(promiseConstructor, 'allSettled', promiseAllSettled);
	}
}
