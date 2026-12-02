import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
	AUXILIARY_ROUTE_COUNT,
	AUXILIARY_ROUTES,
	ROUTES,
	ROUTE_COUNT,
	SCREEN_ROUTES,
	SCREEN_ROUTE_COUNT,
	type AccessLevel,
	type QueryType,
	type RouteGroup,
	type RouteKind
} from '../../src/lib/router/routes.js';
import {
	getRouteById,
	matchRoute,
	parseQuery,
	resolveLocation
} from '../../src/lib/router/match.js';
import { buildHash, normalizeHash } from '../../src/lib/router/normalize.js';
import { ScrollMemory } from '../../src/lib/router/scroll.js';

interface ManifestRoute {
	id: string;
	path: string;
	group: RouteGroup;
	access: AccessLevel;
	kind: RouteKind;
	title: string;
	query?: Record<string, QueryType>;
}

interface Manifest {
	screens: ManifestRoute[];
	auxiliary: ManifestRoute[];
}

const manifest = JSON.parse(
	readFileSync(new URL('../../src/lib/router/routes.manifest.json', import.meta.url), 'utf8')
) as Manifest;

function routeIdOf(hash: string): string {
	const resolution = resolveLocation(hash);
	expect(resolution.kind, `route attendue pour ${hash}`).toBe('route');
	if (resolution.kind !== 'route') throw new Error('route attendue');
	return resolution.route.id;
}

function concretePath(path: string): string {
	return path
		.split('/')
		.map((segment) => (segment.startsWith(':') ? `sample-${segment.slice(1)}` : segment))
		.join('/');
}

describe('normalizeHash — variantes d’URL de la référence', () => {
	it('accepte un hash simple', () => {
		const normalized = normalizeHash('#/home');
		expect(normalized.path).toBe('home');
		expect(normalized.hash).toBe('#/home');
		expect(normalized.changed).toBe(false);
	});

	it('normalise le bang redirect #!/', () => {
		const normalized = normalizeHash('#!/home');
		expect(normalized.path).toBe('home');
		expect(normalized.hash).toBe('#/home');
		expect(normalized.changed).toBe(true);
	});

	it('normalise le bang #! seul vers la racine', () => {
		expect(normalizeHash('#!/').path).toBe('');
		expect(normalizeHash('#!/').hash).toBe('#/');
	});

	it('normalise la variante #/!/…', () => {
		expect(normalizeHash('#/!/home').path).toBe('home');
	});

	it('accepte les anciennes URLs .html', () => {
		const normalized = normalizeHash('#/home.html');
		expect(normalized.path).toBe('home');
		expect(normalized.hash).toBe('#/home');
		expect(normalized.changed).toBe(true);
	});

	it('conserve la query en retirant .html', () => {
		const normalized = normalizeHash('#/details.html?id=abc');
		expect(normalized.path).toBe('details');
		expect(normalized.query.get('id')).toBe('abc');
		expect(normalized.hash).toBe('#/details?id=abc');
	});

	it('convertit l’ancien wizardstart.html', () => {
		expect(normalizeHash('#/wizardstart.html').path).toBe('wizard/start');
	});

	it('convertit l’ancien wizarduser.html avec query', () => {
		const normalized = normalizeHash('#/wizarduser.html?foo=1');
		expect(normalized.path).toBe('wizard/user');
		expect(normalized.query.get('foo')).toBe('1');
	});

	it('retire les slashes superflus', () => {
		expect(normalizeHash('#//home//').path).toBe('home');
		expect(normalizeHash('#/dashboard/users/').path).toBe('dashboard/users');
	});

	it('lit le hash d’une URL absolue', () => {
		expect(normalizeHash('http://127.0.0.1:4173/web/#!/movies').path).toBe('movies');
	});

	it('traite un hash vide comme la racine', () => {
		const normalized = normalizeHash('');
		expect(normalized.path).toBe('');
		expect(normalized.hash).toBe('#/');
	});

	it('décode les segments percent-encodés', () => {
		expect(normalizeHash('#/logs/a%20b').path).toBe('logs/a b');
	});

	it('accepte un hash sans slash initial', () => {
		expect(normalizeHash('#home').path).toBe('home');
	});

	it('construit un hash canonique', () => {
		expect(buildHash('dashboard/users')).toBe('#/dashboard/users');
		expect(buildHash('details', new URLSearchParams({ id: 'abc def' }))).toBe(
			'#/details?id=abc+def'
		);
	});
});

describe('resolveLocation — table de routes et fallback', () => {
	it('résout #/home vers l’écran Accueil', () => {
		expect(routeIdOf('#/home')).toBe('home');
	});

	it('résout la racine vers home par défaut', () => {
		const resolution = resolveLocation('#/');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('home');
		expect(resolution.defaulted).toBe(true);
		expect(resolution.canonicalHash).toBe('#/home');
	});

	it('résout #/wizard vers la première étape', () => {
		const resolution = resolveLocation('#/wizard');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('wizard-start');
		expect(resolution.defaulted).toBe(true);
		expect(resolution.canonicalHash).toBe('#/wizard/start');
	});

	it('résout l’index du dashboard', () => {
		const resolution = resolveLocation('#/dashboard');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('dashboard');
		expect(resolution.route.kind).toBe('index');
	});

	it('résout une route dashboard imbriquée', () => {
		expect(routeIdOf('#/dashboard/users')).toBe('dashboard-users');
	});

	it('résout un paramètre de fichier de journal', () => {
		const resolution = resolveLocation('#/dashboard/logs/server.log');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('dashboard-logs-file');
		expect(resolution.params.file).toBe('server.log');
	});

	it('préfère un segment statique à un paramètre', () => {
		const resolution = resolveLocation('#/dashboard/plugins/repositories');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('dashboard-plugins-repositories');
		expect(resolution.params).toEqual({});
	});

	it('résout le paramètre pluginId et sa query typée', () => {
		const resolution = resolveLocation('#/dashboard/plugins/abc?tab=config');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.params.pluginId).toBe('abc');
		expect(resolution.query.tab).toBe('config');
	});

	it('résout deux paramètres utilisateur', () => {
		const resolution = resolveLocation('#/dashboard/users/user-1/display');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.params).toEqual({ userId: 'user-1', tab: 'display' });
	});

	it('résout #/details?id=…', () => {
		const resolution = resolveLocation('#/details?id=abc&serverId=srv');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('details');
		expect(resolution.query).toEqual({ id: 'abc', serverId: 'srv' });
	});

	it('résout #/wizard/start', () => {
		expect(routeIdOf('#/wizard/start')).toBe('wizard-start');
	});

	it('résout la page de configuration de plugin', () => {
		const resolution = resolveLocation('#/configurationpage?id=abc&name=Demo');
		expect(resolution.kind).toBe('route');
		if (resolution.kind !== 'route') return;
		expect(resolution.route.id).toBe('configurationpage');
		expect(resolution.query).toEqual({ id: 'abc', name: 'Demo' });
	});

	it('retombe en fallback sur une route inconnue', () => {
		const resolution = resolveLocation('#/not-a-route');
		expect(resolution.kind).toBe('fallback');
		expect(resolution.route).toBeNull();
		expect(resolution.path).toBe('not-a-route');
		expect(resolution.canonicalHash).toBe('#/not-a-route');
	});

	it('reste sensible à la casse comme la référence', () => {
		expect(resolveLocation('#/Home').kind).toBe('fallback');
	});

	it('normalise une route inconnue en .html avant fallback', () => {
		const resolution = resolveLocation('#/not-a-route.html');
		expect(resolution.kind).toBe('fallback');
		expect(resolution.path).toBe('not-a-route');
		expect(resolution.canonicalHash).toBe('#/not-a-route');
	});

	it('conserve la query inconnue brute sans la typer', () => {
		const resolution = resolveLocation('#/details?id=abc&unknown=42');
		expect(resolution.kind).toBe('route');
		expect(resolution.rawQuery.get('unknown')).toBe('42');
		expect(resolution.query.unknown).toBeUndefined();
	});

	it('garde la première valeur d’une query répétée', () => {
		const resolution = resolveLocation('#/details?id=a&id=b');
		expect(resolution.query.id).toBe('a');
	});

	it('résout les routes avec paramètres du manifeste', () => {
		for (const route of [...manifest.screens, ...manifest.auxiliary]) {
			const resolution = resolveLocation(`#/${concretePath(route.path)}`);
			expect(resolution.kind, route.path).toBe('route');
			if (resolution.kind !== 'route') continue;
			expect(resolution.route.id, route.path).toBe(route.id);
		}
	});
});

describe('parseQuery — coercition typée', () => {
	it('convertit les nombres', () => {
		const query = parseQuery(
			{ startPositionTicks: 'number' },
			new URLSearchParams('startPositionTicks=120')
		);
		expect(query.startPositionTicks).toBe(120);
	});

	it('ignore un nombre invalide mais garde la query brute', () => {
		const raw = new URLSearchParams('startPositionTicks=abc');
		expect(parseQuery({ startPositionTicks: 'number' }, raw)).toEqual({});
		expect(raw.get('startPositionTicks')).toBe('abc');
	});

	it('convertit les booléens', () => {
		expect(parseQuery({ enable: 'boolean' }, new URLSearchParams('enable=true'))).toEqual({
			enable: true
		});
		expect(parseQuery({ enable: 'boolean' }, new URLSearchParams('enable=0'))).toEqual({
			enable: false
		});
	});

	it('ignore un booléen invalide', () => {
		expect(parseQuery({ enable: 'boolean' }, new URLSearchParams('enable=peut-être'))).toEqual({});
	});

	it('collecte les tableaux', () => {
		expect(parseQuery({ tag: 'string[]' }, new URLSearchParams('tag=a&tag=b'))).toEqual({
			tag: ['a', 'b']
		});
	});
});

describe('table générée depuis le manifeste', () => {
	it('compte 65 routes d’écran et 3 routes auxiliaires', () => {
		expect(SCREEN_ROUTE_COUNT).toBe(65);
		expect(AUXILIARY_ROUTE_COUNT).toBe(3);
		expect(ROUTE_COUNT).toBe(68);
		expect(manifest.screens).toHaveLength(65);
		expect(manifest.auxiliary).toHaveLength(3);
	});

	it('n’a ni identifiant ni chemin dupliqué', () => {
		const ids = ROUTES.map((route) => route.id);
		const paths = ROUTES.map((route) => route.path);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Set(paths).size).toBe(paths.length);
	});

	it('génère exactement les entrées du manifeste', () => {
		const expected = [...manifest.screens, ...manifest.auxiliary].map((route) => ({
			id: route.id,
			path: route.path,
			group: route.group,
			access: route.access,
			kind: route.kind,
			title: route.title,
			query: route.query ?? {}
		}));
		expect(
			ROUTES.map((route) => ({
				id: route.id,
				path: route.path,
				group: route.group,
				access: route.access,
				kind: route.kind,
				title: route.title,
				query: route.query
			}))
		).toEqual(expected);
	});

	it('expose un accès par identifiant', () => {
		expect(getRouteById('home')?.path).toBe('home');
		expect(getRouteById('dashboard-users-tab')?.params).toEqual(['userId', 'tab']);
		expect(getRouteById('unknown')).toBeUndefined();
	});

	it('mappe chaque écran sur une définition du manifeste', () => {
		const manifestScreens = new Set(manifest.screens.map((route) => route.id));
		expect(SCREEN_ROUTES.every((route) => manifestScreens.has(route.id))).toBe(true);
	});

	it('résout chaque route auxiliaire', () => {
		for (const route of AUXILIARY_ROUTES) {
			expect(matchRoute(route.path)?.route.id).toBe(route.id);
		}
	});
});

describe('ScrollMemory', () => {
	it('mémorise et restaure une position', () => {
		const memory = new ScrollMemory();
		memory.save('#/home', 320);
		expect(memory.restore('#/home')).toBe(320);
		expect(memory.size).toBe(1);
	});

	it('retourne undefined pour une route inconnue', () => {
		expect(new ScrollMemory().restore('#/home')).toBeUndefined();
	});

	it('ignore les positions invalides', () => {
		const memory = new ScrollMemory();
		memory.save('#/home', -1);
		memory.save('#/home', Number.NaN);
		expect(memory.restore('#/home')).toBeUndefined();
	});

	it('se vide', () => {
		const memory = new ScrollMemory();
		memory.save('#/home', 10);
		memory.clear();
		expect(memory.restore('#/home')).toBeUndefined();
	});
});
