import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import {
	REFERENCE_PLUGIN_SPECS,
	classifySources,
	reportClientPlugins,
	resetClientPluginReporting
} from '../../src/lib/client-plugins/index.js';

interface FakeNativeShell {
	getPlugins?: () => unknown;
}

interface FakeWindow {
	NativeShell?: FakeNativeShell;
	/** Plugin factice injecté par un shell natif : ne doit jamais être appelé. */
	evilPlugin?: () => unknown;
}

const fakeWindow = globalThis.window as unknown as FakeWindow;

function noopWarn(): { messages: string[]; warn: (message: string) => void } {
	const messages: string[] = [];
	return { messages, warn: (message: string) => messages.push(message) };
}

beforeEach(() => {
	resetClientPluginReporting();
	delete fakeWindow.NativeShell;
});

afterEach(() => {
	delete fakeWindow.NativeShell;
	resetClientPluginReporting();
});

describe('diagnostic de plugins client — dégradation contrôlée', () => {
	it('signale une entrée inconnue de config.json sans casser le boot', async () => {
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => ['htmlVideoPlayer/plugin', 'acme/plugin'],
			nativeShellPlugins: () => null,
			warn
		});

		expect(report.native).toEqual(['htmlVideoPlayer/plugin']);
		expect(report.unsupported).toEqual(['acme/plugin']);
		expect(report.invalid).toEqual([]);
		expect(messages).toHaveLength(1);
		expect(messages[0]).toContain('« acme/plugin »');
		expect(messages[0]).toContain('ADR-0013');
		expect(messages[0]).toContain('iframe (#60)');
	});

	it('reste silencieux quand config.json ne liste que les 15 plugins de la référence', async () => {
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => [...REFERENCE_PLUGIN_SPECS],
			nativeShellPlugins: () => null,
			warn
		});

		expect(report.native).toHaveLength(15);
		expect(report.message).toBeNull();
		expect(messages).toEqual([]);
	});

	it('ignore les entrées invalides en les nommant, sans lever', async () => {
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => [null, 42, {}, ''],
			nativeShellPlugins: () => null,
			warn
		});

		expect(report.invalid).toHaveLength(4);
		expect(report.unsupported).toEqual([]);
		expect(messages[0]).toContain('4 entrée(s) de plugin invalide(s)');
	});

	it('n’exécute jamais un module injecté par window.NativeShell', async () => {
		let called = 0;
		const injected = (): void => {
			called += 1;
			throw new Error('ce plugin ne doit pas être exécuté');
		};

		fakeWindow.NativeShell = { getPlugins: () => ['acme/plugin'] };
		fakeWindow.evilPlugin = injected;
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => null,
			warn
		});

		expect(report.unsupported).toEqual(['acme/plugin']);
		expect(called).toBe(0);
		expect(messages[0]).toContain('via NativeShell');
		expect(fakeWindow.evilPlugin).toBe(injected);
	});

	it('un config.json absent ou en erreur rend un rapport vide, pas une exception', async () => {
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => {
				throw new Error('réseau coupé');
			},
			nativeShellPlugins: () => null,
			warn
		});

		expect(report.entries).toEqual([]);
		expect(report.message).toBeNull();
		expect(messages).toEqual([]);
	});

	it('un NativeShell qui jette à getPlugins() n’empêche pas le rapport', async () => {
		fakeWindow.NativeShell = {
			getPlugins: () => {
				throw new Error('shell cassé');
			}
		};
		const { messages, warn } = noopWarn();

		const report = await reportClientPlugins({
			loadConfigPlugins: async () => ['acme/other'],
			warn
		});

		expect(report.unsupported).toEqual(['acme/other']);
		expect(messages).toHaveLength(1);
	});

	it('n’émet le message qu’une fois, sauf demande explicite', async () => {
		const { messages, warn } = noopWarn();
		const options = {
			loadConfigPlugins: async () => ['acme/plugin'],
			nativeShellPlugins: () => null,
			warn
		};

		await reportClientPlugins(options);
		await reportClientPlugins(options);
		expect(messages).toHaveLength(1);

		await reportClientPlugins({ ...options, force: true });
		expect(messages).toHaveLength(2);
	});

	it('classe plusieurs sources et dédoublonne les entrées signalées', () => {
		const report = classifySources([
			{ name: 'config.json', specs: ['acme/plugin', 'syncPlay/plugin'] },
			{ name: 'NativeShell', specs: ['acme/plugin'] }
		]);

		expect(report.unsupported).toEqual(['acme/plugin']);
		expect(report.native).toEqual(['syncPlay/plugin']);
		expect(report.message).toContain('1 via config.json');
		expect(report.message).toContain('1 via NativeShell');
	});
});
