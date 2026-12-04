import { describe, expect, it } from 'bun:test';

import { parseConventional, renderChangelog } from '../../scripts/changelog.mjs';

describe('titre conventional → section du journal', () => {
	it('classe feat/fix/perf/docs', () => {
		expect(parseConventional('feat(admin): journal des tâches (#120)')).toMatchObject({
			type: 'feat',
			scope: 'admin',
			breaking: false,
			subject: 'journal des tâches',
			section: 'Ajouts'
		});
		expect(parseConventional('fix(player): reprise après seek').section).toBe('Corrections');
		expect(parseConventional('perf(home): moins de JS initial').section).toBe('Performance');
		expect(parseConventional('docs(install): montage /web').section).toBe('Documentation');
	});

	it('regroupe build/ci/chore dans les sections de maintenance', () => {
		expect(parseConventional('build(ci): release depuis un tag').section).toBe(
			'Construction et CI'
		);
		expect(parseConventional('chore: nettoyage').section).toBe('Maintenance');
	});

	it('isole les ruptures et les titres non conventionnels', () => {
		expect(parseConventional('feat(api)!: retrait de l’ancien client').section).toBe(
			'Changements incompatibles'
		);
		expect(parseConventional('Mise à jour diverse').section).toBe('Autres');
	});
});

describe('rendu du journal', () => {
	const reference = { short: '6d967b1', date: '2026-12-01' };
	const pullRequests = [
		{
			number: 1,
			title: 'feat(admin): journal (#1)',
			url: 'https://example.test/1',
			mergedAt: '2026-12-02T10:00:00Z'
		},
		{
			number: 2,
			title: 'fix(player): seek (#2)',
			url: 'https://example.test/2',
			mergedAt: '2026-12-03T10:00:00Z'
		}
	];

	it('trie les sections et lie les PR', () => {
		const text = renderChangelog({
			version: '13.0.0',
			date: '2026-12-05',
			reference,
			pullRequests
		});
		expect(text).toContain('## 13.0.0 — 2026-12-05');
		expect(text).toContain('jellyfin/jellyfin-web@6d967b1');
		expect(text.indexOf('### Ajouts')).toBeLessThan(text.indexOf('### Corrections'));
		expect(text).toContain('- journal (admin) — [#1](https://example.test/1)');
		expect(text).toContain('- seek (player) — [#2](https://example.test/2)');
	});

	it('rend une entrée vide explicite', () => {
		const text = renderChangelog({
			version: '13.0.1',
			date: '2026-12-06',
			reference,
			pullRequests: []
		});
		expect(text).toContain('_Aucune PR fusionnée dans cette version._');
	});
});
