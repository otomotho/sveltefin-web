import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
	compareSemver,
	issueTitle,
	latestRelease,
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
