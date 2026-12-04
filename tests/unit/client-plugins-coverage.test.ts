import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
	CLIENT_PLUGIN_COVERAGE,
	REFERENCE_PLUGIN_SPECS,
	classifyPluginSpecs,
	isNativeCovered,
	isReferencePlugin,
	pluginSpecKey
} from '../../src/lib/client-plugins/index.js';

interface ReferencePlugin {
	readonly id: string;
	readonly spec: string;
}

const referencePlugins: readonly ReferencePlugin[] = JSON.parse(
	readFileSync(join(import.meta.dir, '../../parity/plugins.json'), 'utf8')
);

describe('couverture des 15 plugins client de la référence', () => {
	it('couvre 15/15 plugins et 15/15 entrées config.json', () => {
		expect(CLIENT_PLUGIN_COVERAGE).toHaveLength(15);
		expect(REFERENCE_PLUGIN_SPECS).toHaveLength(15);

		expect(CLIENT_PLUGIN_COVERAGE.map((plugin) => plugin.id).sort()).toEqual(
			referencePlugins.map((plugin) => plugin.id).sort()
		);
		expect([...REFERENCE_PLUGIN_SPECS].sort()).toEqual(
			referencePlugins.map((plugin) => plugin.spec).sort()
		);
	});

	it('n’a ni identifiant ni entrée dupliqués', () => {
		expect(new Set(CLIENT_PLUGIN_COVERAGE.map((plugin) => plugin.id)).size).toBe(15);
		expect(new Set(REFERENCE_PLUGIN_SPECS).size).toBe(15);
	});

	it('chaque ligne nomme un point d’extension, un effet et une issue de suivi', () => {
		for (const plugin of CLIENT_PLUGIN_COVERAGE) {
			expect(plugin.hook.length).toBeGreaterThan(0);
			expect(plugin.effect.length).toBeGreaterThan(0);
			expect(Number.isInteger(plugin.issue)).toBe(true);
		}
	});

	it('tout équivalent natif est réimplémenté, tracé et testé par un fichier existant', () => {
		for (const plugin of CLIENT_PLUGIN_COVERAGE) {
			if (plugin.status === 'native') {
				expect(isNativeCovered(plugin)).toBe(true);
				expect(plugin.native).not.toBeNull();
				expect(plugin.followUp).toBeNull();
				for (const test of plugin.tests) {
					expect(existsSync(join(import.meta.dir, test))).toBe(true);
				}
			} else {
				// Un écart ne peut pas se contenter du statut : il porte sa suite.
				expect(plugin.followUp).not.toBeNull();
				expect(plugin.native).toBeNull();
			}
		}
	});

	it('aucun plugin natif n’est sans test', () => {
		const untested = CLIENT_PLUGIN_COVERAGE.filter(
			(plugin) => plugin.status === 'native' && plugin.tests.length === 0
		);
		expect(untested).toEqual([]);
	});
});

describe('normalisation des entrées de plugin', () => {
	it('reconnaît les formes de la référence et les identifiants nus', () => {
		expect(pluginSpecKey('htmlVideoPlayer/plugin')).toBe('htmlvideoplayer');
		expect(pluginSpecKey('./syncPlay/plugin.js')).toBe('syncplay');
		expect(pluginSpecKey('stillWatching/plugin.ts')).toBe('stillwatching');
		expect(pluginSpecKey('backdropScreensaver/')).toBe('backdropscreensaver');
		expect(pluginSpecKey('  SyncPlay/plugin  ')).toBe('syncplay');
	});

	it('rejette les entrées vides ou non textuelles', () => {
		expect(pluginSpecKey('')).toBeNull();
		expect(pluginSpecKey('   ')).toBeNull();
		expect(pluginSpecKey('/plugin')).toBeNull();
		expect(pluginSpecKey(null)).toBeNull();
		expect(pluginSpecKey(42)).toBeNull();
		expect(pluginSpecKey({})).toBeNull();
	});

	it('distingue les plugins de la référence, les inconnus et les globals window', () => {
		expect(isReferencePlugin('htmlVideoPlayer/plugin')).toBe(true);
		expect(isReferencePlugin('REMOTEplayer')).toBe(true);
		expect(isReferencePlugin('acme/plugin')).toBe(false);
		expect(isReferencePlugin('window:acme')).toBe(false);
		expect(isReferencePlugin('../../evil/plugin')).toBe(false);
	});

	it('classe sans lever, y compris sur des valeurs invalides', () => {
		expect(classifyPluginSpecs(['syncPlay/plugin', 'acme/plugin', null, 7, ''])).toEqual([
			{ spec: 'syncPlay/plugin', status: 'native' },
			{ spec: 'acme/plugin', status: 'unsupported' },
			{ spec: 'null', status: 'invalid' },
			{ spec: '7', status: 'invalid' },
			{ spec: '', status: 'invalid' }
		]);
		expect(classifyPluginSpecs('pas un tableau')).toEqual([]);
		expect(classifyPluginSpecs(undefined)).toEqual([]);
	});
});
