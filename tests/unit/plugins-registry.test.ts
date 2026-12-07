import { describe, expect, it } from 'bun:test';

import { builtinPlugins } from '../../src/lib/plugins/index.js';
import { enabledPlugins } from '../../src/lib/plugins/registry.js';

const enabled = (config: unknown) => enabledPlugins(config, builtinPlugins);

describe('registre des plugins internes', () => {
	it('sans clé sveltefin, aucun plugin — cœur 1:1', () => {
		expect(enabled({})).toEqual({ plugins: [], ignored: [] });
		expect(enabled({ plugins: ['rating'] })).toEqual({ plugins: [], ignored: [] });
		expect(enabled(null)).toEqual({ plugins: [], ignored: [] });
	});

	it('une liste vide ou malformée ne rend aucun plugin', () => {
		expect(enabled({ sveltefin: { plugins: [] } })).toEqual({ plugins: [], ignored: [] });
		expect(enabled({ sveltefin: { plugins: 'rating' } })).toEqual({
			plugins: [],
			ignored: []
		});
		expect(enabled({ sveltefin: { plugins: [1, null, '  '] } })).toEqual({
			plugins: [],
			ignored: []
		});
	});

	it('active le plugin demandé, par son id', () => {
		const result = enabled({ sveltefin: { plugins: ['rating'] } });

		expect(result.ignored).toEqual([]);
		expect(result.plugins.map((plugin) => plugin.id)).toEqual(['rating']);
		expect(result.plugins[0]).toBe(builtinPlugins[0]);
	});

	it('ignore un id inconnu en le signalant, sans exception', () => {
		const result = enabled({ sveltefin: { plugins: ['inconnu', 'rating', 'autre'] } });

		expect(result.plugins.map((plugin) => plugin.id)).toEqual(['rating']);
		expect(result.ignored).toEqual(['inconnu', 'autre']);
	});

	it('conserve l’ordre déclaré et ne rend pas deux fois le même plugin', () => {
		const result = enabled({ sveltefin: { plugins: ['rating', 'rating'] } });

		expect(result.plugins.map((plugin) => plugin.id)).toEqual(['rating']);
		expect(result.ignored).toEqual([]);
	});
});
