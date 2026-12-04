import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
	LEGACY_PATH_ALIASES,
	LEGACY_URL_ENTRIES,
	type LegacyUrlStatus
} from '../../src/lib/router/legacy-urls.js';
import { resolveLocation } from '../../src/lib/router/match.js';
import { buildHash, normalizeHash } from '../../src/lib/router/normalize.js';
import { SCREEN_ROUTES, AUXILIARY_ROUTES } from '../../src/lib/router/routes.js';

/**
 * Table de correspondance des URLs legacy (issue #70).
 *
 * La source de vérité machine est `src/lib/router/legacy-urls.ts` ; la table
 * committée pour les humains est `docs/legacy-routes.md`. Ces tests garantissent
 * que les deux restent alignées et que chaque URL historique résout soit vers un
 * écran, soit vers une redirection — jamais vers un écran blanc.
 */

function basePath(hash: string): string {
	return hash.split('?')[0] ?? hash;
}

/** Compare un hash concret à une cible qui peut contenir des paramètres (`:id`). */
function matchesTarget(hash: string, target: string): boolean {
	const pattern = target
		.split('/')
		.map((segment) =>
			segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
		)
		.join('/');
	return new RegExp(`^${pattern}$`).test(hash);
}

/** Androïde : la redirection est stable, sans boucle. */
function expectStable(hash: string): void {
	expect(normalizeHash(hash).hash, `normalisation instable de ${hash}`).toBe(hash);
	expect(resolveLocation(hash).canonicalHash, `résolution instable de ${hash}`).toBe(hash);
}

describe('table de correspondance legacy — résolution', () => {
	it('contient au moins 30 cas (critère de l’issue)', () => {
		expect(LEGACY_URL_ENTRIES.length).toBeGreaterThanOrEqual(30);
	});

	for (const entry of LEGACY_URL_ENTRIES) {
		it(`${entry.legacy} → ${entry.target} (${entry.status})`, () => {
			const resolution = resolveLocation(entry.sample);

			// Un fallback = écran « route introuvable » : l'URL legacy n'est résolue
			// ni par un écran, ni par une redirection.
			expect(resolution.kind, `${entry.legacy} tombe en fallback`).toBe('route');
			if (resolution.kind !== 'route') return;

			expect(resolution.route.id, `${entry.legacy} résout vers ${resolution.route.id}`).toBe(
				entry.routeId
			);
			expect(
				matchesTarget(basePath(resolution.canonicalHash), entry.target),
				`${entry.legacy} : ${basePath(resolution.canonicalHash)} ≠ ${entry.target}`
			).toBe(true);

			// Pas de boucle : la cible canonique se résout en elle-même.
			expectStable(basePath(resolution.canonicalHash));
		});
	}

	it('documente chaque statut attendu', () => {
		const statuses = new Set<LegacyUrlStatus>(LEGACY_URL_ENTRIES.map((entry) => entry.status));
		for (const status of statuses) {
			expect(['screen', 'redirect', 'placeholder', 'divergence']).toContain(status);
		}
		// Les quatre catégories doivent être représentées dans l'audit.
		expect(statuses.has('screen')).toBe(true);
		expect(statuses.has('redirect')).toBe(true);
		expect(statuses.has('placeholder')).toBe(true);
		expect(statuses.has('divergence')).toBe(true);
	});
});

describe('alias de chemins — redirections sans boucle', () => {
	it('n’a pas d’alias en double', () => {
		const froms = LEGACY_PATH_ALIASES.map((alias) => alias.from);
		expect(new Set(froms).size).toBe(froms.length);
	});

	for (const alias of LEGACY_PATH_ALIASES) {
		it(`#/${alias.from} → #/${alias.to}`, () => {
			const resolution = resolveLocation(`#/${alias.from}`);
			expect(resolution.kind).toBe('route');
			expect(basePath(resolution.canonicalHash)).toBe(`#/${alias.to}`);
			// La cible d'un alias ne doit pas elle-même être un alias (pas de chaîne
			// de redirections) ni tomber en fallback.
			expect(
				LEGACY_PATH_ALIASES.some((candidate) => candidate.from === alias.to),
				`${alias.to} est lui-même un alias`
			).toBe(false);
			expectStable(`#/${alias.to}`);
		});
	}

	it('redirige l’ancien catalogue de plugins du dashboard', () => {
		const resolution = resolveLocation('#/dashboard/plugins/catalog');
		expect(resolution.kind).toBe('route');
		expect(resolution.canonicalHash).toBe('#/dashboard/plugins');
	});

	it('redirige les anciens chemins wizard sans .html (PUBLIC_PATHS)', () => {
		const steps = ['start', 'user', 'library', 'settings', 'remoteaccess', 'finish'] as const;
		for (const step of steps) {
			const resolution = resolveLocation(`#/wizard${step}`);
			expect(resolution.kind, `#/wizard${step}`).toBe('route');
			expect(resolution.canonicalHash, `#/wizard${step}`).toBe(`#/wizard/${step}`);
		}
	});

	it('conserve la query lors d’une redirection', () => {
		const resolution = resolveLocation('#/dashboard/plugins/catalog?tab=repositories');
		expect(resolution.kind).toBe('route');
		expect(resolution.canonicalHash).toBe('#/dashboard/plugins?tab=repositories');
	});
});

describe('variantes de format — .html, #!/, #/!/ sur toutes les routes', () => {
	const allRoutes = [...SCREEN_ROUTES, ...AUXILIARY_ROUTES];

	for (const route of allRoutes) {
		const concrete = route.path
			.split('/')
			.map((segment) => (segment.startsWith(':') ? `sample-${segment.slice(1)}` : segment))
			.join('/');

		it(`${route.id} accepte .html, #!/ et #/!/`, () => {
			for (const variant of [
				`#/${concrete}.html`,
				`#!/${concrete}`,
				`#/!/${concrete}`,
				`#/${concrete}`
			]) {
				const resolution = resolveLocation(variant);
				expect(resolution.kind, `${route.id} via ${variant}`).toBe('route');
				if (resolution.kind !== 'route') continue;
				expect(resolution.route.id, `${route.id} via ${variant}`).toBe(route.id);
			}
		});
	}

	it('préserve la query en retirant .html', () => {
		const resolution = resolveLocation('#/details.html?id=demo&serverId=srv');
		expect(resolution.canonicalHash).toBe('#/details?id=demo&serverId=srv');
	});

	it('préserve les query historiques non typées', () => {
		const resolution = resolveLocation('#/list?type=Movie&IsFavorite=true&startIndex=40');
		expect(resolution.kind).toBe('route');
		expect(resolution.rawQuery.get('IsFavorite')).toBe('true');
		expect(resolution.rawQuery.get('startIndex')).toBe('40');
		// Une clé hors schéma ne doit pas être perdue à la canonicalisation.
		expect(resolution.canonicalHash).toContain('IsFavorite=true');
		expect(resolution.canonicalHash).toContain('startIndex=40');
	});

	it('construit des hashes canoniques stables', () => {
		expect(buildHash('details', new URLSearchParams({ id: 'demo' }))).toBe('#/details?id=demo');
		expect(buildHash('dashboard/plugins')).toBe('#/dashboard/plugins');
	});
});

describe('table documentée — cohérence avec la source machine', () => {
	const doc = readFileSync(new URL('../../docs/legacy-routes.md', import.meta.url), 'utf8');
	// Chaque ligne d'URL legacy commence par `| \`#…` (y compris `#!/`) : les autres
	// tableaux du document (contrôleurs, légende) ne sont pas confondus.
	const documentedRows = doc
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.startsWith('| `#'))
		.map((line) => {
			const [, legacy = '', controller = '', status = '', target = ''] = line
				.split('|')
				.map((cell) => cell.trim());
			return { legacy: legacy.replaceAll('`', ''), controller, status, target };
		});

	it('documente exactement les entrées de la table machine', () => {
		expect(documentedRows).toHaveLength(LEGACY_URL_ENTRIES.length);
		const documented = new Set(documentedRows.map((row) => row.legacy));
		for (const entry of LEGACY_URL_ENTRIES) {
			expect(documented.has(entry.legacy), `ligne manquante dans le doc : ${entry.legacy}`).toBe(
				true
			);
		}
	});

	it('documente la cible de chaque entrée', () => {
		for (const entry of LEGACY_URL_ENTRIES) {
			const row = documentedRows.find((candidate) => candidate.legacy === entry.legacy);
			expect(row, `ligne absente : ${entry.legacy}`).toBeDefined();
			if (!row) continue;
			expect(row.target, `cible divergente pour ${entry.legacy}`).toContain(entry.target);
		}
	});

	it('documente le contrôleur de la référence', () => {
		for (const entry of LEGACY_URL_ENTRIES) {
			const row = documentedRows.find((candidate) => candidate.legacy === entry.legacy);
			if (!row || !entry.controller) continue;
			expect(row.controller, `contrôleur divergent pour ${entry.legacy}`).toContain(
				entry.controller
			);
		}
	});
});
