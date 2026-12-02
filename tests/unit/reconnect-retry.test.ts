import { describe, expect, it } from 'bun:test';

import { NetworkStatus, type NetworkEventTarget } from '#lib/ui/states/network.svelte.js';
import { ReconnectRetry } from '#lib/ui/states/reconnect.svelte.js';

type Listener = () => void;

class FakeTarget implements NetworkEventTarget {
	#listeners = new Map<string, Set<Listener>>();

	addEventListener(type: 'online' | 'offline', listener: Listener): void {
		if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
		this.#listeners.get(type)!.add(listener);
	}

	removeEventListener(type: 'online' | 'offline', listener: Listener): void {
		this.#listeners.get(type)?.delete(listener);
	}

	dispatch(type: 'online' | 'offline'): void {
		for (const listener of this.#listeners.get(type) ?? []) listener();
	}
}

function setup(probeValue: { current: boolean }) {
	const target = new FakeTarget();
	const status = new NetworkStatus({ target, probe: () => probeValue.current });
	const stop = status.start();

	return {
		status,
		goOffline() {
			probeValue.current = false;
			target.dispatch('offline');
		},
		async goOnline() {
			probeValue.current = true;
			target.dispatch('online');
			await Promise.resolve();
			await Promise.resolve();
		},
		stop
	};
}

describe('ReconnectRetry — reprise à la reconnexion', () => {
	it('réessaie automatiquement une action idempotente mise en attente', async () => {
		const probe = { current: true };
		const { status, goOffline, goOnline, stop } = setup(probe);
		let runs = 0;
		const retry = new ReconnectRetry({
			network: status,
			idempotent: true,
			run: async () => {
				runs += 1;
				return runs;
			}
		});

		expect(await retry.execute()).toBe(1);
		goOffline();
		expect(await retry.execute()).toBeNull();
		expect(retry.status).toBe('queued');
		expect(runs).toBe(1);

		await goOnline();
		expect(retry.status).toBe('idle');
		expect(runs).toBe(2);

		retry.dispose();
		stop();
	});

	it('ne relance pas une action non idempotente et propose « Réessayer »', async () => {
		const probe = { current: true };
		const { status, goOffline, goOnline, stop } = setup(probe);
		let runs = 0;
		const retry = new ReconnectRetry({
			network: status,
			idempotent: false,
			run: async () => {
				runs += 1;
			}
		});

		goOffline();
		expect(await retry.execute()).toBeNull();
		expect(retry.status).toBe('queued');

		await goOnline();
		expect(retry.status).toBe('needs-confirmation');
		expect(runs).toBe(0);

		await retry.retry();
		expect(retry.status).toBe('idle');
		expect(runs).toBe(1);

		retry.dispose();
		stop();
	});

	it('propose « Réessayer » si le réessai automatique échoue encore', async () => {
		const probe = { current: true };
		const { status, goOffline, goOnline, stop } = setup(probe);
		let runs = 0;
		const retry = new ReconnectRetry({
			network: status,
			idempotent: true,
			run: async () => {
				runs += 1;
				throw new Error('toujours hors service');
			}
		});

		goOffline();
		await retry.execute();
		await goOnline();

		expect(runs).toBe(1);
		expect(retry.status).toBe('needs-confirmation');

		retry.dispose();
		stop();
	});

	it('se désabonne à la destruction', async () => {
		const probe = { current: true };
		const { status, goOffline, goOnline, stop } = setup(probe);
		let runs = 0;
		const retry = new ReconnectRetry({
			network: status,
			idempotent: true,
			run: async () => {
				runs += 1;
			}
		});

		goOffline();
		await retry.execute();
		retry.dispose();

		await goOnline();
		expect(runs).toBe(0);

		stop();
	});
});
