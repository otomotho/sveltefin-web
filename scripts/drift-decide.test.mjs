import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import {
	applyBump,
	bumpVersion,
	DECISION,
	decide,
	EXIT,
	ISSUE_TITLE,
	PR_BRANCH,
	prTitle,
	renderIssueBody,
	renderPrBody,
	syncLocaleCatalogs
} from './drift-decide.mjs';

const PIN = {
	commit: 'a'.repeat(40),
	short: 'aaaaaaa',
	version: '13.0.0',
	date: '2026-12-01'
};
const MASTER = {
	commit: 'b'.repeat(40),
	short: 'bbbbbbb',
	version: '13.0.0',
	date: '2026-12-04',
	// Cible publiée : le cas normal depuis la politique « on épingle les releases ».
	ref: 'v13.0.0',
	release: true,
	tag: 'v13.0.0'
};

/** Dérive minimale, surchargeable par catégorie. */
function drift({
	commits = 5,
	routes = {},
	api = {},
	locales = {},
	plugins = {},
	files = [],
	master = MASTER
} = {}) {
	const entries = files.map((entry) => ({
		status: 'M',
		priority: 'screen',
		area: 'dashboard',
		...entry
	}));
	return {
		schema: 1,
		reference: {
			repository: 'jellyfin/jellyfin-web',
			url: 'https://github.com/jellyfin/jellyfin-web.git',
			pin: PIN,
			master,
			commits
		},
		categories: {
			routes: {
				pinned: 68,
				master: 68,
				added: [],
				removed: [],
				renamed: [],
				changed: [],
				manifest: { count: 68, pin: {}, master: {}, inSync: true },
				...routes
			},
			api: {
				pinned: 108,
				master: 108,
				added: [],
				removed: [],
				changed: [],
				manifest: { count: 108, missing: [], extra: [], divergent: [], inSync: true },
				usedByUs: [],
				...api
			},
			locales: {
				pinned: 109,
				master: 109,
				added: [],
				removed: [],
				manifest: { count: 109, pin: {}, master: {}, inSync: true },
				...locales
			},
			plugins: {
				pinned: 15,
				master: 15,
				added: [],
				removed: [],
				renamed: [],
				changed: [],
				manifest: { count: 15, missing: [], extra: [], divergent: [], inSync: true },
				...plugins
			},
			files: {
				total: entries.length,
				byStatus: { A: 0, M: entries.length, D: 0, R: 0 },
				byPriority: {
					screen: entries.filter((entry) => entry.priority === 'screen').length,
					code: entries.filter((entry) => entry.priority === 'code').length,
					noise: entries.filter((entry) => entry.priority === 'noise').length
				},
				entries
			}
		},
		commits: []
	};
}

const tempDirs = [];
after(() => {
	for (const directory of tempDirs) rmSync(directory, { recursive: true, force: true });
});

function workspace() {
	const directory = mkdtempSync(join(tmpdir(), 'drift-decide-'));
	tempDirs.push(directory);
	return directory;
}

describe('décision', () => {
	it('ne fait rien quand master est au niveau du pin', () => {
		const decision = decide(drift({ commits: 0 }));
		assert.equal(decision.decision, DECISION.none);
		assert.equal(EXIT[decision.decision], 0);
		assert.deepEqual(decision.blockers, []);
	});

	it('ne fait rien quand les commits sont identiques même avec un compteur', () => {
		const decision = decide(drift({ master: PIN }));
		assert.equal(decision.decision, DECISION.none);
	});

	it('bumpe automatiquement une dérive de traductions, docs et CI', () => {
		const decision = decide(
			drift({
				locales: { added: ['xx'], removed: [] },
				files: [
					{ path: 'src/strings/fr.json', priority: 'noise', area: 'traductions' },
					{ path: 'docs/readme.md', priority: 'noise', area: 'docs' },
					{ path: 'src/scripts/foo.js', priority: 'code', area: 'code' }
				]
			})
		);
		assert.equal(decision.decision, DECISION.mechanical);
		assert.equal(EXIT[decision.decision], 10);
		assert.equal(decision.blockers.length, 0);
		assert.ok(decision.notes.some((note) => note.includes('xx')));
	});

	it('refuse le bump mécanique quand la cible n’est pas une release publiée', () => {
		const decision = decide(
			drift({
				master: { ...MASTER, ref: 'origin/master', release: false, tag: null },
				files: [{ path: 'docs/readme.md', priority: 'noise', area: 'docs' }]
			})
		);
		assert.equal(decision.decision, DECISION.none);
		assert.equal(EXIT[decision.decision], 0);
		assert.match(decision.reasons.join(' '), /non publiée/);
		assert.match(decision.reasons.join(' '), /canal de veille/);
	});

	it('refuse aussi quand le statut de release est inconnu (échec fermé)', () => {
		// `release` absent : un rapport produit par une version antérieure du script
		// ne doit jamais autoriser un bump.
		const withoutStatus = structuredClone(MASTER);
		delete withoutStatus.release;
		delete withoutStatus.tag;
		const decision = decide(
			drift({
				master: withoutStatus,
				files: [{ path: 'docs/readme.md', priority: 'noise', area: 'docs' }]
			})
		);
		assert.equal(decision.decision, DECISION.none);
	});

	it('exige une revue pour un membre API retiré et un fichier d’écran', () => {
		const decision = decide(
			drift({
				api: {
					removed: [
						{
							name: 'getNamedConfiguration',
							kind: 'method',
							files: ['src/plugins/htmlVideoPlayer/plugin.js']
						}
					],
					usedByUs: [{ name: 'getNamedConfiguration', side: 'removed', references: 10 }]
				},
				files: [
					{
						path: 'src/components/homesections/homesections.js',
						priority: 'screen',
						area: 'home sections'
					}
				]
			})
		);
		assert.equal(decision.decision, DECISION.decision);
		assert.equal(EXIT[decision.decision], 20);
		assert.deepEqual(
			decision.blockers.map((blocker) => blocker.category),
			['api', 'screens']
		);
		assert.match(decision.blockers[0].entries[0], /10 référence/);
	});

	it('exige une revue pour une route renommée', () => {
		const decision = decide(
			drift({ routes: { renamed: [{ from: '/old', to: '/new', keys: ['page:old'] }] } })
		);
		assert.equal(decision.decision, DECISION.decision);
		assert.match(decision.reasons[0], /route/);
	});

	it('exige une revue pour une route dont la page change', () => {
		const decision = decide(
			drift({ routes: { changed: [{ path: '/home', pin: ['a'], master: ['b'] }] } })
		);
		assert.equal(decision.decision, DECISION.decision);
		assert.equal(decision.blockers[0].category, 'routes');
	});

	it('exige une revue pour un plugin client modifié', () => {
		const decision = decide(
			drift({
				plugins: {
					changed: [{ id: 'chromecast', changes: { source: { pin: 'a', master: 'b' } } }]
				}
			})
		);
		assert.equal(decision.decision, DECISION.decision);
		assert.equal(decision.blockers[0].category, 'plugins');
	});

	it('exige une revue pour un fichier d’écran seul', () => {
		const decision = decide(
			drift({
				files: [{ path: 'src/apps/dashboard/routes/index.tsx', priority: 'screen', area: 'dashboard' }]
			})
		);
		assert.equal(decision.decision, DECISION.decision);
		assert.equal(decision.blockers[0].category, 'screens');
	});
});

describe('rendus et identifiants', () => {
	const decision = decide(
		drift({ api: { removed: [{ name: 'getNamedConfiguration', kind: 'method', files: [] }] } })
	);

	it('garde un titre de PR stable et un titre d’issue dédupliquable', () => {
		assert.equal(prTitle(PIN, MASTER), 'chore(parity): bump reference jellyfin-web@aaaaaaa → bbbbbbb');
		assert.match(ISSUE_TITLE, /drift/);
		assert.equal(PR_BRANCH, 'chore/parity-drift');
	});

	it('joint le rapport de dérive à la décision', () => {
		const report = '# Dérive de la référence\n\nmesure fixe';
		const prBody = renderPrBody({ decision, report });
		const issueBody = renderIssueBody({ decision, report });
		assert.match(prBody, /bump mécanique/);
		assert.match(issueBody, /Décision requise/);
		assert.match(issueBody, /getNamedConfiguration/);
		assert.match(issueBody, /mesure fixe/);
	});
});

describe('bump mécanique', () => {
	it('ne change que la référence de version.json', () => {
		const info = {
			name: 'sveltefin-web',
			version: '13.0.0',
			license: 'GPL-2.0-or-later',
			reference: {
				project: 'jellyfin/jellyfin-web',
				version: PIN.version,
				commit: PIN.commit,
				date: PIN.date
			},
			compatibility: { jellyfinServer: '12.4.x' }
		};
		const next = bumpVersion(info, MASTER);
		assert.deepEqual(next.reference, {
			project: 'jellyfin/jellyfin-web',
			version: MASTER.version,
			commit: MASTER.commit,
			date: MASTER.date
		});
		assert.equal(next.version, '13.0.0');
		assert.equal(next.compatibility.jellyfinServer, '12.4.x');
	});

	it('aligne les catalogues de locales sur la référence', () => {
		const root = workspace();
		const referenceDir = workspace();
		mkdirSync(join(root, 'src/strings'), { recursive: true });
		mkdirSync(join(referenceDir, 'src/strings'), { recursive: true });
		writeFileSync(join(referenceDir, 'src/strings/a.json'), '{"a":1}\n');
		writeFileSync(join(referenceDir, 'src/strings/b.json'), '{"b":2}\n');
		writeFileSync(join(root, 'src/strings/a.json'), '{"a":0}\n');
		writeFileSync(join(root, 'src/strings/c.json'), '{"c":3}\n');

		const result = syncLocaleCatalogs({ root, referenceDir });
		assert.equal(result.written, 2);
		assert.deepEqual(result.removed, ['c']);
		assert.equal(readFileSync(join(root, 'src/strings/a.json'), 'utf8'), '{"a":1}\n');
		assert.equal(readFileSync(join(root, 'src/strings/b.json'), 'utf8'), '{"b":2}\n');
	});

	it('écrit version.json, le pin du manifeste et les locales, clone d’abord', () => {
		const root = workspace();
		const referenceDir = join(root, '.cache/jellyfin-web');
		mkdirSync(join(root, 'src/lib/router'), { recursive: true });
		mkdirSync(join(root, 'src/strings'), { recursive: true });
		mkdirSync(join(referenceDir, 'src/strings'), { recursive: true });
		writeFileSync(join(referenceDir, 'src/strings/fr.json'), '{"fr":1}\n');
		writeFileSync(
			join(root, 'version.json'),
			`${JSON.stringify({
				name: 'sveltefin-web',
				version: '13.0.0',
				license: 'GPL-2.0-or-later',
				reference: {
					project: 'jellyfin/jellyfin-web',
					version: PIN.version,
					commit: PIN.commit,
					date: PIN.date
				},
				compatibility: { jellyfinServer: '12.4.x' }
			}, null, '\t')}\n`
		);
		writeFileSync(
			join(root, 'src/lib/router/routes.manifest.json'),
			`${JSON.stringify({ reference: 'jellyfin/jellyfin-web@aaaaaaa', screens: [], auxiliary: [] }, null, '\t')}\n`
		);

		const calls = [];
		const applied = applyBump({
			drift: drift(),
			root,
			referenceDir,
			ensure: (cacheDir, reference) => calls.push({ cacheDir, reference })
		});

		assert.deepEqual(calls, [
			{
				cacheDir: referenceDir,
				reference: { url: 'https://github.com/jellyfin/jellyfin-web.git', commit: MASTER.commit }
			}
		]);
		assert.equal(applied.version.reference.commit, MASTER.commit);
		const version = JSON.parse(readFileSync(join(root, 'version.json'), 'utf8'));
		assert.equal(version.reference.commit, MASTER.commit);
		assert.equal(version.reference.date, MASTER.date);
		const manifest = JSON.parse(
			readFileSync(join(root, 'src/lib/router/routes.manifest.json'), 'utf8')
		);
		assert.equal(manifest.reference, 'jellyfin/jellyfin-web@bbbbbbb');
		assert.equal(readFileSync(join(root, 'src/strings/fr.json'), 'utf8'), '{"fr":1}\n');
	});
});
