import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
	compareSemver,
	EXIT,
	issueTitle,
	latestRelease,
	main,
	normalizeRelease,
	publishedReleases
} from './release-watch.mjs';

/**
 * Le mode `--latest-tag` est la **cible du job de dérive** : il décide quel commit
 * peut être épinglé. Une régression ici n'échoue pas bruyamment, elle fige
 * silencieusement les bumps — d'où ces tests hors ligne.
 */

const RELEASES = [
	{
		tag_name: 'v13.1.0',
		published_at: '2026-12-20T10:00:00Z',
		html_url: 'https://example/v13.1.0',
		draft: false,
		prerelease: true
	},
	{
		tag_name: 'v13.0.0',
		published_at: '2026-12-05T10:00:00Z',
		html_url: 'https://example/v13.0.0',
		draft: false,
		prerelease: false
	},
	{
		tag_name: 'v12.10.1',
		published_at: '2026-11-20T10:00:00Z',
		html_url: 'https://example/v12.10.1',
		draft: false,
		prerelease: false
	},
	{
		tag_name: 'v12.10.0',
		published_at: '2026-11-01T10:00:00Z',
		html_url: 'https://example/v12.10.0',
		draft: false,
		prerelease: false
	},
	{
		tag_name: 'v99.0.0',
		published_at: '2026-12-30T10:00:00Z',
		html_url: 'https://example/v99.0.0',
		draft: true,
		prerelease: false
	},
	{
		tag_name: 'nightly',
		published_at: '2026-12-30T10:00:00Z',
		html_url: 'https://example/nightly',
		draft: false,
		prerelease: false
	}
];

describe('releases publiées', () => {
	it('écarte brouillons, pré-releases et tags non semver', () => {
		const tags = publishedReleases(RELEASES).map((release) => release.tag);
		assert.deepEqual(tags.sort(), ['v12.10.0', 'v12.10.1', 'v13.0.0']);
	});

	it('trie numériquement : v12.10.1 après v13.0.0', () => {
		assert.ok(compareSemver('12.10.1', '12.9.0') > 0);
		assert.ok(compareSemver('12.9.0', '13.0.0') < 0);
	});

	it('retient la release publiée la plus récente, jamais un brouillon plus haut', () => {
		const latest = latestRelease(RELEASES);
		assert.equal(latest.tag, 'v13.0.0');
		assert.equal(latest.version, '13.0.0');
	});

	it('ne renvoie null que s’il n’y a aucune release publiée', () => {
		assert.equal(latestRelease([]), null);
		assert.equal(latestRelease([{ tag_name: 'nightly', draft: false, prerelease: false }]), null);
	});

	it('accepte les objets déjà normalisés (`tag` au lieu de `tag_name`)', () => {
		const latest = latestRelease([
			{ tag: 'v12.4', name: '12.4', date: '2026-10-26', body: '', notesUrl: '' }
		]);
		assert.equal(latest.tag, 'v12.4');
	});
});

describe('normalisation et titre d’issue', () => {
	it('normalise la date à la journée et calcule la version', () => {
		const release = normalizeRelease(RELEASES[1]);
		assert.equal(release.tag, 'v13.0.0');
		assert.equal(release.version, '13.0.0');
		assert.equal(release.date, '2026-12-05');
	});

	it('garde un titre stable par version, avec le préfixe v', () => {
		assert.equal(issueTitle({ tag: 'v13.0.0' }), '[release] jellyfin-web v13.0.0');
		assert.equal(issueTitle({ tag: '13.0.0' }), '[release] jellyfin-web v13.0.0');
	});
});

/**
 * Le chemin « une issue par version » est la raison d'être du script : sans ces
 * tests, sa première preuve serait la première vraie release amont. Tout passe
 * par `fetchImpl`, donc rien ne sort du processus.
 */
function stubFetch(routes) {
	const calls = [];
	const fetchImpl = async (url, init = {}) => {
		const method = String(init.method ?? 'GET').toUpperCase();
		const path = String(url).replace(/^https:\/\/api\.github\.com/, '');
		calls.push({ method, path, body: init.body });
		const handler = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`];
		if (!handler) throw new Error(`route non prévue : ${method} ${path}`);
		const payload = handler({ method, path, body: init.body });
		return {
			ok: true,
			status: 200,
			text: async () => JSON.stringify(payload)
		};
	};
	return { fetchImpl, calls };
}

const ISSUES = 'GET /repos/jellyfin/jellyfin-web/issues?state=all&per_page=100';

async function runWatch(routes, argv, deps = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'release-watch-'));
	try {
		const { fetchImpl, calls } = stubFetch(routes);
		const code = await main([...argv, '--out', dir], {
			fetchImpl,
			token: 'test-token',
			log: () => {},
			warn: () => {},
			...deps
		});
		const decision = JSON.parse(readFileSync(join(dir, 'decision.json'), 'utf8'));
		const body = readFileSync(join(dir, 'issue-body.md'), 'utf8');
		return { code, calls, decision, body };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const SIMULATE = [
	'--simulate-release',
	'v12.5',
	'--pin-version',
	'12.4.0',
	'--api',
	'https://api.github.com'
];

describe('une issue par version, sans réseau', () => {
	it('crée l’issue quand la version est plus récente que la référence', async () => {
		const { code, calls, decision } = await runWatch(
			{
				[ISSUES]: () => [],
				'POST /repos/jellyfin/jellyfin-web/issues': () => ({
					number: 42,
					html_url: 'https://github.com/jellyfin/jellyfin-web/issues/42'
				})
			},
			SIMULATE
		);

		assert.equal(code, EXIT.published);
		assert.equal(decision.action, 'created');
		assert.equal(decision.issue.number, 42);

		const posts = calls.filter((call) => call.method === 'POST');
		assert.equal(posts.length, 1, 'une seule création, jamais deux');
		const payload = JSON.parse(posts[0].body);
		assert.equal(payload.title, '[release] jellyfin-web v12.5');
		assert.deepEqual(payload.labels, ['area/parity']);
		assert.match(payload.body, /v12\.5/);
	});

	it('met à jour l’issue existante ouverte au lieu d’en créer une seconde', async () => {
		const { code, calls, decision } = await runWatch(
			{
				[ISSUES]: () => [
					{
						number: 7,
						state: 'open',
						title: '[release] jellyfin-web v12.5',
						html_url: 'https://github.com/jellyfin/jellyfin-web/issues/7'
					}
				],
				'PATCH /repos/jellyfin/jellyfin-web/issues/7': () => ({
					html_url: 'https://github.com/jellyfin/jellyfin-web/issues/7'
				})
			},
			SIMULATE
		);

		assert.equal(code, EXIT.published);
		assert.equal(decision.action, 'updated');
		assert.equal(calls.filter((call) => call.method === 'POST').length, 0);
		assert.equal(calls.filter((call) => call.method === 'PATCH').length, 1);
	});

	it('ne rouvre pas une issue déjà fermée pour cette version', async () => {
		const { code, calls, decision } = await runWatch(
			{
				[ISSUES]: () => [
					{
						number: 8,
						state: 'closed',
						title: '[release] jellyfin-web v12.5',
						html_url: 'https://github.com/jellyfin/jellyfin-web/issues/8'
					}
				]
			},
			SIMULATE
		);

		assert.equal(code, EXIT.none);
		assert.equal(decision.action, 'none');
		assert.equal(calls.filter((call) => call.method !== 'GET').length, 0);
	});
});
