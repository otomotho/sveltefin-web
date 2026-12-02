// Résolution d'un emplacement hash vers une route typée de `routes.ts`.
//
// La table vient du manifeste JSON (65 routes d'écran + 3 routes auxiliaires). Le matching
// est volontairement simple : segments statiques prioritaires sur les paramètres, pas de
// regex arbitraire, et une route inconnue retourne un fallback explicite.

import { buildHash, normalizeHash, type NormalizedHash } from './normalize.js';
import { ROUTES, type QuerySchema, type RouteDefinition } from './routes.js';

export type QueryValue = string | number | boolean | readonly string[];
export type TypedQuery = Readonly<Record<string, QueryValue>>;
export type RouteParams = Readonly<Record<string, string>>;

interface ResolutionBase {
	/** Chemin normalisé demandé (segments décodés, sans slash superflu). */
	readonly path: string;
	/** Query brute : conserve les clés inconnues du schéma de route. */
	readonly rawQuery: URLSearchParams;
	/** Query typée selon le schéma de la route (clés inconnues absentes). */
	readonly query: TypedQuery;
	/** Hash normalisé (bang, `.html`, slashes) avant route par défaut. */
	readonly normalizedHash: string;
	/** Hash canonique à écrire dans l'URL (route par défaut résolue). */
	readonly canonicalHash: string;
	/** Vrai quand la route vient d'un index (`#/`, `#/wizard`). */
	readonly defaulted: boolean;
}

export interface MatchedResolution extends ResolutionBase {
	readonly kind: 'route';
	readonly route: RouteDefinition;
	readonly params: RouteParams;
}

export interface FallbackResolution extends ResolutionBase {
	readonly kind: 'fallback';
	readonly route: null;
	readonly params: RouteParams;
}

export type Resolution = MatchedResolution | FallbackResolution;

interface CompiledRoute {
	readonly route: RouteDefinition;
	readonly segments: readonly string[];
	readonly score: number;
}

function compileRoute(route: RouteDefinition): CompiledRoute {
	const segments = route.path.split('/');
	const score = segments.reduce((total, segment) => total + (segment.startsWith(':') ? 1 : 10), 0);
	return { route, segments, score };
}

// Les segments statiques gagnent sur les paramètres (comme le classement React Router).
const COMPILED_ROUTES = ROUTES.map(compileRoute).sort((left, right) => right.score - left.score);
const ROUTES_BY_ID = new Map(ROUTES.map((route) => [route.id, route]));

function decodeParam(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function parseBoolean(value: string): boolean | undefined {
	switch (value.toLowerCase()) {
		case '1':
		case 'true':
		case 'yes':
		case 'on':
			return true;
		case '0':
		case 'false':
		case 'no':
		case 'off':
			return false;
		default:
			return undefined;
	}
}

function parseNumber(value: string): number | undefined {
	if (value.trim().length === 0) return undefined;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
}

/** Parse la query selon le schéma de la route ; les clés inconnues restent dans `rawQuery`. */
export function parseQuery(schema: QuerySchema, rawQuery: URLSearchParams): TypedQuery {
	const query: Record<string, QueryValue> = {};

	for (const [key, type] of Object.entries(schema)) {
		const values = rawQuery.getAll(key);
		if (values.length === 0) continue;

		switch (type) {
			case 'string': {
				query[key] = values[0];
				break;
			}
			case 'number': {
				const parsed = parseNumber(values[0]);
				if (parsed !== undefined) query[key] = parsed;
				break;
			}
			case 'boolean': {
				const parsed = parseBoolean(values[0]);
				if (parsed !== undefined) query[key] = parsed;
				break;
			}
			case 'string[]': {
				query[key] = values;
				break;
			}
		}
	}

	return query;
}

function matchSegments(compiled: CompiledRoute, path: string): RouteParams | null {
	const segments = path.split('/');
	if (segments.length !== compiled.segments.length) return null;

	const params: Record<string, string> = {};
	for (let index = 0; index < segments.length; index += 1) {
		const pattern = compiled.segments[index];
		const value = segments[index];
		if (pattern.startsWith(':')) {
			if (value.length === 0) return null;
			params[pattern.slice(1)] = decodeParam(value);
		} else if (pattern !== value) {
			return null;
		}
	}

	return params;
}

function buildResolution(
	route: RouteDefinition,
	params: RouteParams,
	rawQuery: URLSearchParams,
	canonicalPath: string,
	defaulted: boolean
): MatchedResolution {
	return {
		kind: 'route',
		route,
		params,
		path: canonicalPath,
		rawQuery,
		query: parseQuery(route.query, rawQuery),
		normalizedHash: buildHash(canonicalPath, rawQuery),
		canonicalHash: buildHash(canonicalPath, rawQuery),
		defaulted
	};
}

function routeById(id: string): RouteDefinition | undefined {
	return ROUTES_BY_ID.get(id);
}

/** Résout un chemin normalisé ; les index (`''`, `wizard`) sont convertis en route concrète. */
export function matchRoute(
	path: string,
	rawQuery = new URLSearchParams()
): MatchedResolution | null {
	if (path.length === 0) {
		const home = routeById('home');
		return home ? buildResolution(home, {}, rawQuery, home.path, true) : null;
	}

	if (path === 'wizard') {
		const start = routeById('wizard-start');
		return start ? buildResolution(start, {}, rawQuery, start.path, true) : null;
	}

	for (const compiled of COMPILED_ROUTES) {
		const params = matchSegments(compiled, path);
		if (params) return buildResolution(compiled.route, params, rawQuery, path, false);
	}

	return null;
}

/** Point d'entrée du routeur : normalise puis résout, avec fallback explicite. */
export function resolveLocation(input: string): Resolution {
	const normalized: NormalizedHash = normalizeHash(input);
	const matched = matchRoute(normalized.path, normalized.query);

	if (matched) {
		return { ...matched, normalizedHash: normalized.hash };
	}

	return {
		kind: 'fallback',
		route: null,
		params: {},
		path: normalized.path,
		rawQuery: normalized.query,
		query: {},
		normalizedHash: normalized.hash,
		canonicalHash: normalized.hash,
		defaulted: false
	};
}

export function getRouteById(id: string): RouteDefinition | undefined {
	return routeById(id);
}
