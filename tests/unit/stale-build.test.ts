import { describe, expect, it } from 'bun:test';

import {
	isStaleChunkError,
	scheduleReloadAfterStaleBuild
} from '../../src/lib/ui/states/stale-build.js';

function memoryStorage(values: Record<string, string> = {}) {
	const store = new Map(Object.entries(values));
	return {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key)
	} as unknown as Storage;
}

describe('reprise après déploiement (chunk disparu)', () => {
	it('reconnaît les erreurs d’import de chunk', () => {
		expect(
			isStaleChunkError(new Error('Failed to fetch dynamically imported module: /web/x.js'))
		).toBe(true);
		expect(isStaleChunkError(new Error('Importing a module script failed.'))).toBe(true);
		expect(isStaleChunkError(new Error('Unable to preload CSS for /web/x.css'))).toBe(true);
		expect(isStaleChunkError(new Error('404'))).toBe(false);
		expect(isStaleChunkError(null)).toBe(false);
	});

	it('recharge une seule fois quand rien ne peut être activé', async () => {
		let reloads = 0;
		const deps = {
			storage: memoryStorage(),
			now: () => 1_000,
			reload: () => void (reloads += 1),
			workerContainer: null
		};

		expect(scheduleReloadAfterStaleBuild(deps)).toBe(true);
		expect(reloads).toBe(1);

		// Deuxième échec dans la fenêtre : on ne boucle pas.
		expect(scheduleReloadAfterStaleBuild({ ...deps, now: () => 2_000 })).toBe(false);
		expect(reloads).toBe(1);
	});

	it('active le worker en attente puis recharge sur controllerchange', async () => {
		let reloads = 0;
		const messages: unknown[] = [];
		const control: { listener: (() => void) | null } = { listener: null };
		const timers: (() => void)[] = [];

		const workerContainer = {
			getRegistration: async () => ({ waiting: { postMessage: (message: unknown) => messages.push(message) } }),
			addEventListener: (_type: 'controllerchange', listener: () => void) => {
				control.listener = listener;
			}
		};

		expect(
			scheduleReloadAfterStaleBuild({
				storage: memoryStorage(),
				now: () => 10_000,
				reload: () => void (reloads += 1),
				workerContainer,
				setTimer: (callback) => timers.push(callback)
			})
		).toBe(true);

		// Laisse la promesse `getRegistration` se résoudre.
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(messages).toEqual([{ type: 'SKIP_WAITING' }]);
		control.listener?.();
		expect(reloads).toBe(1);

		// Le minuteur de secours recharge aussi si l'activation n'aboutit pas.
		timers.forEach((callback) => callback());
		expect(reloads).toBe(2);
	});

	it('recharge sans worker quand l’enregistrement n’existe pas', async () => {
		let reloads = 0;

		expect(
			scheduleReloadAfterStaleBuild({
				storage: memoryStorage(),
				reload: () => void (reloads += 1),
				workerContainer: {
					getRegistration: async () => undefined,
					addEventListener: () => undefined
				}
			})
		).toBe(true);

		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(reloads).toBe(1);
	});
});
