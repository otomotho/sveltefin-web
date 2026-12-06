import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	buildIssueBody,
	compareDelta,
	compareSemver,
	EXIT,
	formatSemver,
	issueTitle,
	main,
	parseSemver,
	pickNewerRelease
} from '../../scripts/release-watch.mjs';

const PIN_COMMIT = 'a'.repeat(40);
const tempDirs: string[] = [];

afterAll(() => {
	for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true });
});

/** Dépôt minimal : seul `version.json` est lu par le script. */
function makeRoot(reference = { version: '13.0.0', commit: PIN_COMMIT, date: '2026-12-04' }) {
	const root = mkdtempSync(join(tmpdir(), 'release-watch-'));
	tempDirs.push(root);
	writeFileSync(
		join(root, 'version.json'),
		`${JSON.stringify(
			{
				name: 'sveltefin-web',
				version: '13.0.0',
				license: 'GPL-2.0-or-later',
				reference: { project: 'jellyfin/jellyfin-web', ...reference },
				compatibility: { jellyfinServer: '12.4.x' }
			},
			null,
			2
		)}\n`
	);
	return root;
}

interface FakeCall {
	method: string;
	path: string;
	body?: { title?: string; labels?: string[]; body?: string };
}

interface FakeResult {
	status?: number;
	body?: unknown;
}

type FakeHandler = (context: { method: string; path: string }) => FakeResult;

/**
 * `fetch` factice : route par `METHOD path` et enregistre les appels.
 * Une route absente renvoie 404, comme l'API réelle.
 */
function fakeFetch(routes: Record<string, FakeResult | FakeHandler>) {
	const calls: FakeCall[] = [];
	const fetchImpl = async (url: string, init: Record<string, unknown> = {}) => {
		const path = String(url).replace(/^https:\/\/api\.github\.com/, '');
		const method = String(init.method ?? 'GET').toUpperCase();
		const body = init.body ? JSON.parse(String(init.body)) : undefined;
		calls.push({ method, path, body });
		const handler = routes[`${method} ${path}`] ?? routes[`* ${path}`];
		if (!handler) {
			return {
				ok: false,
				status: 404,
				text: async () => JSON.stringify({ message: 'Not Found' })
			};
		}
		const result = typeof handler === 'function' ? handler({ method, path }) : handler;
		const status = result.status ?? 200;
		return {
			ok: status < 400,
			status,
			text: async () => JSON.stringify(result.body ?? {})
		};
	};
	return { fetchImpl, calls };
}

function githubRelease(
	tag: string,
	{
		published_at = '2026-11-20T10:00:00Z',
		prerelease = false,
		draft = false
	}: { published_at?: string; prerelease?: boolean; draft?: boolean } = {}
) {
	return {
		tag_name: tag,
		name: `jellyfin-web ${tag}`,
		published_at,
		html_url: `https://github.com/jellyfin/jellyfin-web/releases/tag/${tag}`,
		body: `notes ${tag}`,
		prerelease,
		draft
	};
}

const RELEASES_PATH = '/repos/jellyfin/jellyfin-web/releases?per_page=50';
const ISSUES_PATH = '/repos/jellyfin/jellyfin-web/issues?state=all&per_page=100';

describe('semver', () => {
	test('v12.4 vaut 12.4.0, une pré-release précède la finale', () => {
		expect(parseSemver('v12.4')).toEqual({ major: 12, minor: 4, patch: 0, prerelease: [] });
		expect(parseSemver('12.4.0')).toEqual({ major: 12, minor: 4, patch: 0, prerelease: [] });
		const parsed = parseSemver('v12.4');
		expect(parsed).not.toBeNull();
		expect(formatSemver(parsed!)).toBe('12.4.0');
		expect(compareSemver('v12.4-rc1', 'v12.4')).toBeLessThan(0);
		expect(compareSemver('v12.4', 'v12.4.0')).toBe(0);
	});

	test('la comparaison est numérique, pas lexicale', () => {
		// Piège classique : "12.10" < "12.9" en comparaison de chaînes.
		expect(compareSemver('12.10.0', '12.9.0')).toBeGreaterThan(0);
		expect(compareSemver('12.9.0', '12.10.0')).toBeLessThan(0);
		expect(compareSemver('13.0.0', '12.4.0')).toBeGreaterThan(0);
	});

	test('une entrée illisible est refusée explicitement', () => {
		expect(parseSemver('nightly')).toBeNull();
		expect(() => compareSemver('nightly', '12.4.0')).toThrow(/illisible/);
	});
});

describe('pickNewerRelease', () => {
	test('ignore drafts et pré-releases, retient la plus récente', () => {
		const { release, newest, considered } = pickNewerRelease(
			[
				githubRelease('v12.5'),
				githubRelease('v12.6', { draft: true }),
				githubRelease('v12.7', { prerelease: true }),
				githubRelease('v12.4')
			],
			'12.3.0'
		);
		expect(release?.tag).toBe('v12.5');
		expect(newest?.tag).toBe('v12.5');
		expect(considered).toBe(2);
	});

	test('aucune release plus récente que le pin → null', () => {
		expect(pickNewerRelease([githubRelease('v12.4')], '13.0.0').release).toBeNull();
		// égalité exclue : le pin est déjà sur cette release
		expect(pickNewerRelease([githubRelease('v12.4')], '12.4.0').release).toBeNull();
	});

	test('liste vide et pin non semver', () => {
		expect(pickNewerRelease([], '13.0.0')).toEqual({ release: null, newest: null, considered: 0 });
		expect(() => pickNewerRelease([], 'latest')).toThrow(/non semver/);
	});
});

describe('issue', () => {
	test('titre stable, une issue par version', () => {
		expect(issueTitle({ tag: 'v12.5' })).toBe('[release] jellyfin-web v12.5');
		expect(issueTitle({ tag: '12.5' })).toBe('[release] jellyfin-web v12.5');
	});

	test('le corps porte version, date, notes, delta et politique', () => {
		const body = buildIssueBody({
			release: {
				tag: 'v12.5',
				version: '12.5.0',
				name: 'v12.5',
				date: '2026-12-20',
				notesUrl: 'https://github.com/jellyfin/jellyfin-web/releases/tag/v12.5',
				body: ''
			},
			pin: { commit: PIN_COMMIT, version: '12.4.0', date: '2026-12-04' },
			pinVersion: '12.4.0',
			delta: {
				kind: 'clone',
				commits: 12,
				aheadBy: 12,
				behindBy: 0,
				status: 'ahead',
				files: {
					total: 9,
					byStatus: { M: 8, A: 1 },
					byPriority: { screen: 2, code: 5, noise: 2 },
					truncated: false
				},
				classification: {
					decision: 'mechanical',
					reasons: [
						'Aucune route, aucun membre API, aucun plugin client et aucun fichier d’écran implémenté n’a bougé : bump automatique possible.'
					],
					blockers: []
				},
				categories: {
					routes: { added: [], removed: [], renamed: [], changed: [] },
					api: { added: [], removed: [], changed: [], usedByUs: [] },
					locales: { added: ['xx'], removed: [] },
					plugins: { added: [], removed: [], renamed: [], changed: [] }
				}
			}
		});
		expect(body).toContain('`v12.5` (12.5.0)');
		expect(body).toContain('2026-12-20');
		expect(body).toContain('releases/tag/v12.5');
		expect(body).toContain('Commits : 12');
		expect(body).toContain('écrans 2');
		expect(body).toContain('bump automatique possible');
		expect(body).toContain('Locales : 1 ajoutée(s)');
		expect(body).toContain('`[release] jellyfin-web v12.5`');
	});

	test('un delta indisponible est écrit noir sur blanc', () => {
		const body = buildIssueBody({
			release: { tag: 'v12.5', version: '12.5.0', name: '', date: '', notesUrl: '', body: '' },
			pin: { commit: PIN_COMMIT, version: '12.4.0', date: '2026-12-04' },
			pinVersion: '12.4.0',
			delta: { kind: 'unavailable', reason: 'API Compare en 502' }
		});
		expect(body).toContain('Delta non mesurable');
		expect(body).toContain('API Compare en 502');
	});
});

describe('compareDelta', () => {
	test('classe les fichiers et compte les commits', () => {
		const delta = compareDelta({
			status: 'ahead',
			total_commits: 3,
			ahead_by: 3,
			behind_by: 0,
			files: [
				{ status: 'added', filename: 'src/apps/modern/foo.ts' },
				{ status: 'modified', filename: 'src/strings/fr.json' },
				{ status: 'removed', filename: 'README.md' }
			]
		});
		expect(delta.kind).toBe('compare');
		expect(delta.commits).toBe(3);
		expect(delta.files?.total).toBe(3);
		expect(delta.files?.byPriority).toEqual({ screen: 1, code: 0, noise: 2 });
		expect(delta.files?.byStatus).toEqual({ A: 1, M: 1, D: 1, R: 0, C: 0, T: 0, U: 0 });
	});

	test('signale une liste tronquée à 300 fichiers', () => {
		const files = Array.from({ length: 300 }, (_, index) => ({
			status: 'modified',
			filename: `src/file-${index}.ts`
		}));
		expect(compareDelta({ total_commits: 400, files }).files?.truncated).toBe(true);
	});
});

describe('main', () => {
	const silent = { log: () => {}, warn: () => {} };

	test('pin à jour : rien n’est écrit, code 0', async () => {
		const root = makeRoot();
		const { fetchImpl, calls } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { body: [githubRelease('v12.4')] }
		});
		const code = await main(['--dry-run', '--root', root, '--out', join(root, '.release')], {
			fetchImpl,
			token: '',
			...silent
		});
		expect(code).toBe(EXIT.none);
		expect(calls.some((call) => call.method !== 'GET')).toBe(false);
		expect(readFileSync(join(root, '.release/summary.md'), 'utf8')).toContain('aucune action');
	});

	test('release plus récente en dry-run : simulation du corps, aucune écriture', async () => {
		const root = makeRoot({ version: '12.4.0', commit: PIN_COMMIT, date: '2026-10-26' });
		const { fetchImpl, calls } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { body: [githubRelease('v12.5')] },
			[`GET /repos/jellyfin/jellyfin-web/compare/${PIN_COMMIT}...v12.5`]: {
				body: {
					status: 'ahead',
					total_commits: 7,
					ahead_by: 7,
					behind_by: 0,
					files: [{ status: 'modified', filename: 'src/apps/modern/home.ts' }]
				}
			},
			[`GET ${ISSUES_PATH}`]: { body: [] }
		});
		const lines: string[] = [];
		const code = await main(['--dry-run', '--root', root, '--out', join(root, '.release')], {
			fetchImpl,
			token: '',
			log: (line: string) => lines.push(line),
			warn: () => {}
		});
		expect(code).toBe(EXIT.none);
		expect(calls.some((call) => call.method === 'POST' || call.method === 'PATCH')).toBe(false);
		const body = readFileSync(join(root, '.release/issue-body.md'), 'utf8');
		expect(body).toContain('`v12.5` (12.5.0)');
		expect(body).toContain('Commits : 7');
		// `--dry-run` affiche exactement le corps qui serait publié.
		expect(lines.join('\n')).toContain('## Nouvelle release `jellyfin-web`');
	});

	test('crée l’issue une fois (titre stable, label area/parity), code 10', async () => {
		const root = makeRoot({ version: '12.4.0', commit: PIN_COMMIT, date: '2026-10-26' });
		const { fetchImpl, calls } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { body: [githubRelease('v12.5')] },
			[`GET /repos/jellyfin/jellyfin-web/compare/${PIN_COMMIT}...v12.5`]: {
				body: { status: 'ahead', total_commits: 2, files: [] }
			},
			[`GET ${ISSUES_PATH}`]: { body: [] },
			'POST /repos/jellyfin/jellyfin-web/issues': {
				status: 201,
				body: { number: 225, html_url: 'https://github.com/o/r/issues/225' }
			}
		});
		const code = await main(['--root', root, '--out', join(root, '.release')], {
			fetchImpl,
			token: 'test-token',
			...silent
		});
		expect(code).toBe(EXIT.published);
		const create = calls.find((call) => call.method === 'POST');
		expect(create?.path).toBe('/repos/jellyfin/jellyfin-web/issues');
		expect(create?.body?.title).toBe('[release] jellyfin-web v12.5');
		expect(create?.body?.labels).toEqual(['area/parity']);
		expect(readFileSync(join(root, '.release/decision.json'), 'utf8')).toContain('"created"');
	});

	test('met à jour l’issue ouverte existante au lieu d’en créer une', async () => {
		const root = makeRoot({ version: '12.4.0', commit: PIN_COMMIT, date: '2026-10-26' });
		const { fetchImpl, calls } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { body: [githubRelease('v12.5')] },
			[`GET /repos/jellyfin/jellyfin-web/compare/${PIN_COMMIT}...v12.5`]: {
				body: { status: 'ahead', total_commits: 1, files: [] }
			},
			[`GET ${ISSUES_PATH}`]: {
				body: [
					{
						number: 42,
						state: 'open',
						title: '[release] jellyfin-web v12.5',
						html_url: 'https://github.com/o/r/issues/42'
					}
				]
			},
			'PATCH /repos/jellyfin/jellyfin-web/issues/42': { body: { number: 42 } }
		});
		const code = await main(['--root', root, '--out', join(root, '.release')], {
			fetchImpl,
			token: 'test-token',
			...silent
		});
		expect(code).toBe(EXIT.published);
		expect(calls.some((call) => call.method === 'POST')).toBe(false);
		expect(calls.some((call) => call.method === 'PATCH' && call.path.endsWith('/42'))).toBe(true);
	});

	test('issue fermée pour la même version : rien n’est rouvert, code 0', async () => {
		const root = makeRoot({ version: '12.4.0', commit: PIN_COMMIT, date: '2026-10-26' });
		const { fetchImpl, calls } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { body: [githubRelease('v12.5')] },
			[`GET /repos/jellyfin/jellyfin-web/compare/${PIN_COMMIT}...v12.5`]: {
				body: { status: 'ahead', total_commits: 1, files: [] }
			},
			[`GET ${ISSUES_PATH}`]: {
				body: [{ number: 7, state: 'closed', title: '[release] jellyfin-web v12.5' }]
			}
		});
		const code = await main(['--root', root, '--out', join(root, '.release')], {
			fetchImpl,
			token: 'test-token',
			...silent
		});
		expect(code).toBe(EXIT.none);
		expect(calls.some((call) => call.method === 'POST' || call.method === 'PATCH')).toBe(false);
	});

	test('échec visible si l’API Releases est injoignable', async () => {
		const root = makeRoot();
		const { fetchImpl } = fakeFetch({
			[`GET ${RELEASES_PATH}`]: { status: 503, body: { message: 'Service Unavailable' } }
		});
		await expect(
			main(['--root', root, '--out', join(root, '.release')], { fetchImpl, token: '', ...silent })
		).rejects.toThrow(/503/);
	});

	test('simulation : détection prouvée sans réseau, aucune écriture en dry-run', async () => {
		const root = makeRoot({ version: '12.4.0', commit: PIN_COMMIT, date: '2026-10-26' });
		const { fetchImpl, calls } = fakeFetch({ [`GET ${ISSUES_PATH}`]: { body: [] } });
		const code = await main(
			[
				'--dry-run',
				'--simulate-release',
				'v12.5',
				'--pin-version',
				'12.4.0',
				'--root',
				root,
				'--out',
				join(root, '.release')
			],
			{ fetchImpl, token: '', ...silent }
		);
		expect(code).toBe(EXIT.none);
		// Aucune écriture, et aucune lecture des releases : la détection est locale.
		expect(calls.every((call) => call.method === 'GET' && call.path === ISSUES_PATH)).toBe(true);
		expect(readFileSync(join(root, '.release/issue-body.md'), 'utf8')).toContain('Mode simulation');
	});

	test('simulation plus ancienne que le pin : pas de détection', async () => {
		const root = makeRoot({ version: '13.0.0', commit: PIN_COMMIT, date: '2026-12-04' });
		const lines: string[] = [];
		const code = await main(
			['--dry-run', '--simulate-release', 'v12.5', '--root', root, '--out', join(root, '.release')],
			{ token: '', log: (line: string) => lines.push(line), warn: () => {} }
		);
		expect(code).toBe(EXIT.none);
		expect(lines.join('\n')).toContain('pas de détection');
	});
});
