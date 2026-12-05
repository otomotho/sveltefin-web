import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { buildInventory } from './parity-inventory.mjs';
import {
	buildDrift,
	classifyFile,
	compareDrift,
	diffApi,
	diffFiles,
	diffLocales,
	diffPlugins,
	diffRoutes,
	parseNameStatus,
	renderDriftReport,
	REPO_ROOT,
	serializeDrift
} from './parity-drift.mjs';

const FIXTURE = join(REPO_ROOT, 'scripts/parity-fixtures');
const SCRIPT = join(REPO_ROOT, 'scripts/parity-drift.mjs');
const PINNED = buildInventory(FIXTURE);

const REFERENCE = {
	repository: 'jellyfin/jellyfin-web',
	url: 'https://github.com/jellyfin/jellyfin-web.git',
	pin: {
		commit: 'a'.repeat(40),
		short: 'aaaaaaa',
		version: '13.0.0',
		date: '2026-12-01'
	},
	master: {
		commit: 'b'.repeat(40),
		short: 'bbbbbbb',
		version: '13.0.0',
		date: '2026-12-04'
	}
};

const COMMITS = [
	{
		commit: 'b'.repeat(40),
		short: 'bbbbbbb',
		subject: 'fix(home): sections de l’accueil'
	},
	{
		commit: 'c'.repeat(40),
		short: 'ccccccc',
		subject: 'refactor(api): supprime getNamedConfiguration'
	}
];

const FILES = [
	{ status: 'M', path: 'src/components/homesections/homesections.js' },
	{ status: 'M', path: 'src/components/homesections/sections/resume.ts' },
	{ status: 'A', path: 'src/apps/dashboard/routes/index.tsx' },
	{ status: 'M', path: 'src/strings/fr.json' },
	{ status: 'M', path: 'CONTRIBUTORS.md' },
	{ status: 'M', path: 'src/utils/file.ts' },
	{
		status: 'R',
		from: 'src/apps/legacy/routes/user/userprofile.tsx',
		path: 'src/apps/legacy/routes/user/profile.tsx'
	}
];

const tempDirs = [];
after(() => {
	for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true });
});

/** @param {unknown} value */
function clone(value) {
	return structuredClone(value);
}

/** @param {object} inventory */
function manifestsOf(inventory) {
	return {
		routes: {
			reference: 'jellyfin/jellyfin-web@pin',
			paths: inventory.routes.map((route) => route.path)
		},
		api: inventory.api,
		plugins: inventory.plugins,
		locales: inventory.i18n.locales
	};
}

/**
 * @param {{ routes?: object[], api?: object[], plugins?: object[], i18n?: object }} [master]
 */
function driftFor(master = {}) {
	return buildDrift({
		reference: REFERENCE,
		pinned: PINNED,
		master: {
			routes: master.routes ?? PINNED.routes,
			api: master.api ?? PINNED.api,
			plugins: master.plugins ?? PINNED.plugins,
			i18n: master.i18n ?? PINNED.i18n
		},
		manifests: manifestsOf(PINNED),
		usage: {},
		files: FILES,
		commits: COMMITS
	});
}

function runFailure(args) {
	try {
		execFileSync(process.execPath, [SCRIPT, ...args], {
			cwd: REPO_ROOT,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		});
	} catch (error) {
		return {
			status: error.status,
			stderr: String(error.stderr),
			stdout: String(error.stdout)
		};
	}
	assert.fail('la commande aurait dû échouer');
}

function tempRepo() {
	const directory = mkdtempSync(join(tmpdir(), 'parity-drift-repo-'));
	tempDirs.push(directory);
	execFileSync('git', ['init', '-q', directory], { stdio: 'ignore' });
	execFileSync(
		'git',
		[
			'-C',
			directory,
			'-c',
			'user.name=test',
			'-c',
			'user.email=test@example.com',
			'commit',
			'--allow-empty',
			'-m',
			'init'
		],
		{ stdio: 'ignore' }
	);
	execFileSync(
		'git',
		['-C', directory, 'remote', 'add', 'origin', 'https://example.invalid/jellyfin-web.git'],
		{ stdio: 'ignore' }
	);
	return directory;
}

describe('classement des fichiers', () => {
	it('reconnaît les écrans que nous implémentons', () => {
		assert.deepEqual(classifyFile('src/apps/dashboard/routes/index.tsx'), {
			priority: 'screen',
			area: 'dashboard'
		});
		assert.deepEqual(classifyFile('src/components/homesections/sections/resume.ts'), {
			priority: 'screen',
			area: 'home sections'
		});
		assert.deepEqual(classifyFile('src/components/playback/skipsegment.ts'), {
			priority: 'screen',
			area: 'lecture'
		});
		assert.deepEqual(classifyFile('src/plugins/htmlVideoPlayer/plugin.js'), {
			priority: 'screen',
			area: 'lecture'
		});
		assert.deepEqual(classifyFile('src/components/router/appRouter.js'), {
			priority: 'screen',
			area: 'layout'
		});
		assert.deepEqual(classifyFile('src/apps/legacy/routes/user/userprofile.tsx'), {
			priority: 'screen',
			area: 'routes'
		});
	});

	it('range docs, traductions, CI et tests dans le bruit', () => {
		assert.deepEqual(classifyFile('CONTRIBUTORS.md'), { priority: 'noise', area: 'docs' });
		assert.deepEqual(classifyFile('src/strings/fr.json'), {
			priority: 'noise',
			area: 'traductions'
		});
		assert.deepEqual(classifyFile('.github/workflows/ci.yml'), { priority: 'noise', area: 'CI' });
		assert.deepEqual(classifyFile('src/utils/events.test.ts'), {
			priority: 'noise',
			area: 'tests'
		});
		assert.deepEqual(classifyFile('package.json'), {
			priority: 'noise',
			area: 'dépendances'
		});
	});

	it('laisse le reste en code', () => {
		assert.deepEqual(classifyFile('src/utils/file.ts'), { priority: 'code', area: 'code' });
		assert.deepEqual(classifyFile('src/lib/scroller/index.js'), {
			priority: 'code',
			area: 'code'
		});
	});
});

describe('delta des routes', () => {
	it('liste ajouts, retraits, renommages et changements de variantes', () => {
		const master = clone(PINNED.routes).filter((route) => route.path !== '/list');
		const renamed = master.find((route) => route.path === '/mypreferencesmenu');
		renamed.path = '/mypreferences';
		const search = master.find((route) => route.path === '/search');
		search.variants = [search.variants[0]];
		master.push({
			path: '/new-screen',
			category: 'user',
			variants: [
				{
					app: 'modern',
					kind: 'async',
					category: 'user',
					source: 'src/apps/modern/routes/asyncRoutes/user.ts:99'
				}
			]
		});

		const delta = diffRoutes(PINNED.routes, master, manifestsOf(PINNED).routes);

		assert.deepEqual(
			delta.added.map((route) => route.path),
			['/new-screen']
		);
		assert.deepEqual(
			delta.removed.map((route) => route.path),
			['/list']
		);
		assert.deepEqual(delta.renamed, [
			{ from: '/mypreferencesmenu', to: '/mypreferences', keys: ['page:user/settings'] }
		]);
		assert.deepEqual(
			delta.changed.map((change) => change.path),
			['/search']
		);
		assert.equal(delta.manifest.pin.inSync, true);
		assert.ok(delta.manifest.master.missing.includes('/new-screen'));
		assert.ok(delta.manifest.master.extra.includes('/list'));
		assert.ok(delta.manifest.master.extra.includes('/mypreferencesmenu'));
	});

	it('ne renomme pas quand le rapprochement est ambigu', () => {
		const master = clone(PINNED.routes).filter((route) => route.path !== '/list');
		master.find((route) => route.path === '/details').path = '/details-deux';
		// /details-deux et /login-deux partagent le même contrôleur : deux
		// candidats pour un seul retrait, donc pas de renommage automatique.
		const details = master.find((route) => route.path === '/details-deux');
		details.variants = details.variants.map((variant) => ({
			...variant,
			controller: 'partage/controleur'
		}));
		master.push({
			path: '/login-deux',
			category: 'public',
			variants: [
				{
					app: 'modern',
					kind: 'legacy',
					category: 'public',
					controller: 'partage/controleur',
					source: 'src/apps/modern/routes/legacyRoutes/public.ts:99'
				}
			]
		});

		const delta = diffRoutes(PINNED.routes, master, manifestsOf(PINNED).routes);
		// /details-deux et /login-deux partagent un contrôleur, mais /details a deux
		// variantes : le rapprochement n'est pas unique et reste ajout + retrait.
		assert.deepEqual(delta.renamed, []);
		assert.ok(delta.added.some((route) => route.path === '/login-deux'));
		assert.ok(delta.removed.some((route) => route.path === '/details'));
	});
});

describe('delta des membres API', () => {
	it('liste ajouts, retraits, changements de type et références chez nous', () => {
		const master = clone(PINNED.api).filter((member) => member.name !== 'getItems');
		master.push({ name: 'newMethod', kind: 'method', files: ['src/x.ts'] });
		master.find((member) => member.name === 'getCurrentUserId').kind = 'property';

		const delta = diffApi(PINNED.api, master, PINNED.api, { getItems: 3 });

		assert.deepEqual(
			delta.added.map((member) => member.name),
			['newMethod']
		);
		assert.deepEqual(
			delta.removed.map((member) => member.name),
			['getItems']
		);
		assert.deepEqual(delta.changed, [
			{ name: 'getCurrentUserId', pin: 'method', master: 'property' }
		]);
		assert.equal(delta.manifest.inSync, true);
		assert.deepEqual(delta.usedByUs, [
			{ name: 'getItems', side: 'removed', references: 3 },
			{ name: 'newMethod', side: 'added', references: 0 }
		]);
	});

	it('signale un manifeste divergent', () => {
		const manifest = clone(PINNED.api).filter((member) => member.name !== 'getItems');
		manifest.push({ name: 'ghost', kind: 'method', files: [] });

		const delta = diffApi(PINNED.api, PINNED.api, manifest);
		assert.deepEqual(delta.manifest.missing, ['getItems']);
		assert.deepEqual(delta.manifest.extra, ['ghost']);
		assert.equal(delta.manifest.inSync, false);
	});
});

describe('delta des locales et plugins', () => {
	it('liste les locales ajoutées et retirées', () => {
		const delta = diffLocales(['en', 'fr'], ['fr', 'de'], ['en', 'fr']);
		assert.deepEqual(delta.added, ['de']);
		assert.deepEqual(delta.removed, ['en']);
		assert.equal(delta.manifest.pin.inSync, true);
		assert.deepEqual(delta.manifest.master.missing, ['de']);
		assert.deepEqual(delta.manifest.master.extra, ['en']);
		assert.equal(delta.manifest.inSync, false);
	});

	it('détecte un plugin renommé et un champ modifié', () => {
		const master = clone(PINNED.plugins).filter((plugin) => plugin.id !== 'syncplay');
		master.push({
			id: 'syncplay-next',
			folder: 'syncPlay',
			name: 'SyncPlay next',
			type: 'syncplay',
			spec: 'syncPlay/plugin',
			source: 'src/plugins/syncPlay/plugin.js'
		});
		master.find((plugin) => plugin.id === 'htmlvideoplayer').type = 'player';

		const delta = diffPlugins(PINNED.plugins, master, PINNED.plugins);

		assert.deepEqual(delta.renamed, [
			{ from: 'syncplay', to: 'syncplay-next', folder: 'syncPlay' }
		]);
		assert.deepEqual(delta.added, []);
		assert.deepEqual(delta.removed, []);
		assert.deepEqual(delta.changed, [
			{
				id: 'htmlvideoplayer',
				changes: { type: { pin: 'mediaplayer', master: 'player' } }
			}
		]);
		assert.equal(delta.manifest.inSync, true);
	});
});

describe('delta des fichiers', () => {
	it('classe par priorité, garde les renommages et compte les statuts', () => {
		const delta = diffFiles(FILES);

		assert.equal(delta.total, FILES.length);
		assert.deepEqual(delta.byPriority, { screen: 4, code: 1, noise: 2 });
		assert.equal(delta.byStatus.M, 5);
		assert.equal(delta.byStatus.A, 1);
		assert.equal(delta.byStatus.R, 1);

		const renamed = delta.entries.find((entry) => entry.status === 'R');
		assert.equal(renamed.from, 'src/apps/legacy/routes/user/userprofile.tsx');
		assert.equal(renamed.path, 'src/apps/legacy/routes/user/profile.tsx');
		assert.equal(renamed.priority, 'screen');
		assert.equal(renamed.area, 'routes');

		assert.deepEqual(
			delta.entries.map((entry) => entry.priority),
			['screen', 'screen', 'screen', 'screen', 'code', 'noise', 'noise']
		);
	});

	it('parse la sortie -z de git diff --name-status', () => {
		const parsed = parseNameStatus('M\0a.ts\0R100\0old.ts\0new.ts\0A\0b.ts\0D\0gone.ts\0');
		assert.deepEqual(parsed, [
			{ status: 'M', path: 'a.ts' },
			{ status: 'R', from: 'old.ts', path: 'new.ts' },
			{ status: 'A', path: 'b.ts' },
			{ status: 'D', path: 'gone.ts' }
		]);
	});
});

describe('rapport déterministe', () => {
	it('deux exécutions sur le même couple produisent le même rapport', () => {
		const first = driftFor();
		const second = driftFor();

		assert.equal(renderDriftReport(first), renderDriftReport(second));
		assert.equal(serializeDrift(first), serializeDrift(second));
	});

	it('ne contient ni chemin absolu ni horodatage de génération', () => {
		const report = renderDriftReport(driftFor());
		assert.ok(!report.includes(REPO_ROOT), 'aucun chemin du dépôt');
		assert.ok(!report.includes(tmpdir()), 'aucun chemin temporaire');
		assert.doesNotMatch(report, /\b\d{2}:\d{2}:\d{2}\b/, 'aucune heure de génération');
	});

	it('détecte une catégorie modifiée sans toucher les autres', () => {
		const base = driftFor();
		const master = clone(PINNED.api);
		master.push({ name: 'newApi', kind: 'method', files: [] });
		const changed = driftFor({ api: master });

		assert.notEqual(serializeDrift(base), serializeDrift(changed));
		assert.deepEqual(changed.categories.routes, base.categories.routes);
		assert.deepEqual(changed.categories.locales, base.categories.locales);
		assert.deepEqual(
			changed.categories.api.added.map((member) => member.name),
			['newApi']
		);
		assert.match(renderDriftReport(changed), /newApi/);
	});

	it('rend les listes de chaque catégorie, pas seulement des comptes', () => {
		const master = {
			routes: [
				...clone(PINNED.routes),
				{
					path: '/drift-screen',
					category: 'user',
					variants: [
						{
							app: 'modern',
							kind: 'async',
							category: 'user',
							source: 'src/apps/modern/routes/asyncRoutes/user.ts:42'
						}
					]
				}
			],
			api: clone(PINNED.api).filter((member) => member.name !== 'getItems'),
			plugins: clone(PINNED.plugins),
			i18n: { locales: [...PINNED.i18n.locales, 'de'] }
		};
		const report = renderDriftReport(driftFor(master));

		assert.match(report, /### Ajoutées à la référence \(1\)/);
		assert.match(report, /`\/drift-screen`/);
		assert.match(report, /### Retirés de la référence \(1\)/);
		assert.match(report, /`getItems`/);
		assert.match(report, /### Ajoutées à la référence \(1\)/);
		assert.match(report, /`de`/);
	});
});

describe('--check', () => {
	it('accepte un rapport identique et refuse un rapport périmé', () => {
		const expected = driftFor();
		const expectedJson = serializeDrift(expected);
		const expectedReport = renderDriftReport(expected);

		assert.deepEqual(
			compareDrift({
				expected,
				expectedJson,
				expectedReport,
				committedJson: expectedJson,
				committedReport: expectedReport
			}),
			[]
		);

		const stale = clone(expected);
		stale.reference.master.short = 'ddddddd';
		const errors = compareDrift({
			expected,
			expectedJson,
			expectedReport,
			committedJson: serializeDrift(stale),
			committedReport: renderDriftReport(stale)
		});
		assert.ok(errors.some((error) => /couple de commits différent/.test(error)));
		assert.ok(errors.some((error) => /obsolète/.test(error)));
	});

	it('échoue quand une sortie manque', () => {
		const expected = driftFor();
		const errors = compareDrift({
			expected,
			expectedJson: serializeDrift(expected),
			expectedReport: renderDriftReport(expected),
			committedJson: null,
			committedReport: null
		});
		assert.ok(errors.some((error) => /drift\.json absent/.test(error)));
		assert.ok(errors.some((error) => /drift-report\.md absent/.test(error)));
	});
});

describe('robustesse du CLI', () => {
	it('erreur explicite quand le clone est absent', () => {
		const missing = mkdtempSync(join(tmpdir(), 'parity-drift-missing-'));
		tempDirs.push(missing);

		const failure = runFailure(['--cache', missing, '--offline']);
		assert.equal(failure.status, 1);
		assert.match(failure.stderr, /clone de référence absent/);
		assert.match(failure.stderr, /node scripts\/parity-inventory\.mjs/);
	});

	it('erreur explicite quand master est introuvable hors ligne', () => {
		const repo = tempRepo();
		const failure = runFailure(['--cache', repo, '--offline']);
		assert.equal(failure.status, 1);
		assert.match(failure.stderr, /master introuvable/);
		assert.match(failure.stderr, /fetch --depth 1 origin master/);
	});

	it('erreur explicite quand le commit épinglé est injoignable', () => {
		const repo = tempRepo();
		const failure = runFailure([
			'--cache',
			repo,
			'--offline',
			'--master',
			'HEAD',
			'--pin',
			'0'.repeat(40)
		]);
		assert.equal(failure.status, 1);
		assert.match(failure.stderr, /commit épinglé introuvable/);
		assert.match(failure.stderr, /fetch --depth 1 origin/);
	});
});
