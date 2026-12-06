import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import {
	buildInventory,
	collectApiMembers,
	collectLocales,
	collectPlugins,
	collectRoutes,
	collectThemes,
	compareInventory,
	readInventory,
	renderParity,
	REPO_ROOT,
	writeInventory
} from './parity-inventory.mjs';
import { pinnedReference } from './reference.mjs';

const FIXTURE = join(REPO_ROOT, 'scripts/parity-fixtures');
const SCRIPT = join(REPO_ROOT, 'scripts/parity-inventory.mjs');

const tempDirs = [];
after(() => {
	for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true });
});

function workspace() {
	const directory = mkdtempSync(join(tmpdir(), 'parity-inventory-'));
	tempDirs.push(directory);
	return {
		out: join(directory, 'parity'),
		doc: join(directory, 'PARITY.md')
	};
}

function run(args) {
	return execFileSync(process.execPath, [SCRIPT, ...args], {
		cwd: REPO_ROOT,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe']
	});
}

function runFailure(args) {
	try {
		run(args);
	} catch (error) {
		return { status: error.status, stderr: String(error.stderr), stdout: String(error.stdout) };
	}
	assert.fail('la commande aurait dû échouer');
}

describe('extracteurs de la référence', () => {
	it('fusionne les routes modern et legacy par chemin', () => {
		const routes = collectRoutes(FIXTURE);
		const paths = routes.map((route) => route.path);

		assert.equal(routes.length, 19);
		assert.ok(paths.includes('/details'));
		assert.ok(paths.includes('/wizard/start'));
		assert.ok(paths.includes('/dashboard'));
		assert.ok(!paths.includes('/wizard'), 'le path hors tableau wizard est ignoré');
		assert.ok(
			!paths.includes('/dashboard/plugins/catalog'),
			'les redirections ne sont pas inventoriées'
		);

		const details = routes.find((route) => route.path === '/details');
		assert.deepEqual(details.variants.map((variant) => `${variant.app}/${variant.kind}`).sort(), [
			'legacy/legacy',
			'modern/legacy'
		]);

		const video = routes.find((route) => route.path === '/video');
		assert.equal(video.category, 'user');
		assert.equal(video.variants[0].kind, 'special');
	});

	it('compte les membres apiClient distincts avec leurs fichiers', () => {
		const members = collectApiMembers(FIXTURE);

		assert.deepEqual(
			members.map((member) => member.name),
			['getCurrentUserId', 'getItems']
		);
		assert.deepEqual(
			members.map((member) => member.kind),
			['method', 'method']
		);
		assert.deepEqual(members[1].files, ['src/components/consumer.ts']);
	});

	it('lit tous les plugins déclarés dans config.json', () => {
		const plugins = collectPlugins(FIXTURE);

		assert.equal(plugins.length, 4);
		assert.deepEqual(
			plugins.map((plugin) => plugin.folder),
			['experimentalWarnings', 'htmlVideoPlayer', 'stillWatching', 'syncPlay']
		);
		assert.deepEqual(
			plugins.map((plugin) => plugin.type),
			['preplayintercept', 'mediaplayer', 'preplayintercept', 'syncplay']
		);
		assert.equal(
			plugins.find((plugin) => plugin.folder === 'stillWatching').id,
			'still-watching',
			'constante importée résolue'
		);
		assert.ok(plugins.some((plugin) => plugin.id === 'expirementalplaybackwarnings'));
	});

	it('lit les locales et les thèmes', () => {
		assert.deepEqual(collectLocales(FIXTURE), ['en', 'fr']);
		assert.deepEqual(
			collectThemes(FIXTURE).map((theme) => theme.id),
			['dark', 'light', 'appletv']
		);
	});
});

describe('inventaire', () => {
	it('produit une sortie déterministe et sans chemin absolu', () => {
		const first = buildInventory(FIXTURE);
		const second = buildInventory(FIXTURE);

		assert.deepEqual(first, second);
		assert.deepEqual(
			{
				routes: first.routes.length,
				api: first.api.length,
				plugins: first.plugins.length,
				locales: first.i18n.locales.length,
				themes: first.themes.length
			},
			{ routes: 19, api: 2, plugins: 4, locales: 2, themes: 3 }
		);
		const serialized = JSON.stringify(first);
		assert.ok(!serialized.includes(FIXTURE), 'aucun chemin absolu dans les manifestes');
		assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(serialized), 'aucun horodatage dans les manifestes');
	});

	it('assert les comptes mesurés sur la release v12.4', () => {
		const inventory = readInventory(join(REPO_ROOT, 'parity'));

		assert.equal(inventory.routes.length, 68);
		assert.equal(inventory.api.length, 116);
		assert.equal(inventory.api.filter((member) => member.kind === 'method').length, 109);
		assert.deepEqual(
			inventory.api
				.filter((member) => member.kind === 'property')
				.map((member) => member.name)
				.sort(),
			[
				'_sdk',
				'enableAutomaticBitrateDetection',
				'enableAutomaticNetworking',
				'getMaxBandwidth',
				'manualAddressOnly',
				'normalizeImageOptions',
				'onAuthenticated'
			].sort()
		);
		assert.equal(inventory.plugins.length, 15);
		assert.equal(inventory.i18n.locales.length, 108);
		assert.equal(inventory.themes.length, 6);

		assert.ok(inventory.routes.some((route) => route.path === '/home'));
		assert.ok(inventory.routes.some((route) => route.path === '/dashboard/users'));
		assert.ok(inventory.routes.some((route) => route.path === '/wizard/start'));
		assert.ok(inventory.api.some((member) => member.name === 'getItems'));
		assert.ok(inventory.plugins.some((plugin) => plugin.folder === 'experimentalWarnings'));
	});
});

describe('PARITY.md', () => {
	it('rend les comptes, la dérivation et les statuts', () => {
		const inventory = buildInventory(FIXTURE);
		const doc = renderParity({
			inventory,
			issues: {},
			coverage: {
				routes: new Set(),
				api: { has: () => false },
				plugins: new Set(),
				locales: new Set(),
				themes: new Set()
			},
			expected: { routes: 19, api: 2, plugins: 4, locales: 2, themes: 3 }
		});

		// Le pin vient de version.json : le test ne doit pas figer un commit.
		assert.ok(doc.includes(`jellyfin/jellyfin-web@${pinnedReference().commit}`));
		assert.match(doc, /\*\*Total : 19\*\*/);
		assert.match(doc, /\| Routes \| 19 \| 19 \|/);
		assert.match(doc, /non couvert/);
	});
});

describe('mode --check', () => {
	it('compare l’inventaire mesuré aux manifestes', () => {
		const inventory = buildInventory(FIXTURE);

		assert.deepEqual(compareInventory(inventory, inventory), []);
		const stale = {
			...inventory,
			api: [...inventory.api, { name: 'ghostMethod', files: [] }]
		};
		assert.match(compareInventory(inventory, stale).join('\n'), /baisse de compte/);
	});

	it('passe quand les manifestes et PARITY.md sont à jour', () => {
		const { out, doc } = workspace();

		run(['--root', FIXTURE, '--out', out, '--doc', doc]);
		assert.ok(existsSync(join(out, 'routes.json')));
		assert.ok(existsSync(doc));

		const output = run(['--check', '--root', FIXTURE, '--out', out, '--doc', doc]);
		assert.match(
			output,
			/parity --check: à jour \(19 routes, 2 API, 4 plugins, 2 locales, 3 thèmes\)/
		);
	});

	it('échoue sur une baisse de compte sans réécrire les manifestes', () => {
		const { out, doc } = workspace();
		run(['--root', FIXTURE, '--out', out, '--doc', doc]);

		const apiPath = join(out, 'api.json');
		const api = JSON.parse(readFileSync(apiPath, 'utf8'));
		api.push({ name: 'ghostMethod', files: [] });
		writeFileSync(apiPath, `${JSON.stringify(api, null, 2)}\n`);

		const failure = runFailure(['--check', '--root', FIXTURE, '--out', out, '--doc', doc]);
		assert.equal(failure.status, 1);
		assert.match(failure.stderr, /api: baisse de compte \(2 mesuré, 3 au manifeste\)/);
		assert.equal(JSON.parse(readFileSync(apiPath, 'utf8')).length, 3, '--check ne réécrit pas');
	});

	it('échoue quand PARITY.md est absent', () => {
		const { out, doc } = workspace();
		run(['--root', FIXTURE, '--out', out, '--doc', doc]);
		rmSync(doc);

		const failure = runFailure(['--check', '--root', FIXTURE, '--out', out, '--doc', doc]);
		assert.equal(failure.status, 1);
		assert.match(failure.stderr, /PARITY\.md absent/);
	});

	it('écrit des manifestes relisibles à l’identique', () => {
		const { out } = workspace();
		const inventory = buildInventory(FIXTURE);

		writeInventory(out, inventory);
		assert.deepEqual(readInventory(out), inventory);
	});
});
