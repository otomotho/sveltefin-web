import { describe, expect, it, spyOn } from 'bun:test';

import {
	NetworkStatus,
	type NetworkEventTarget
} from '#lib/ui/states/network.svelte.js';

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

	count(type: 'online' | 'offline'): number {
		return this.#listeners.get(type)?.size ?? 0;
	}
}

describe('NetworkStatus — événements du navigateur, sans polling', () => {
	it('part de l’état de la sonde puis suit les événements online/offline', () => {
		const target = new FakeTarget();
		const status = new NetworkStatus({ target, probe: () => true });
		const stop = status.start();

		expect(status.online).toBe(true);

		target.dispatch('offline');
		expect(status.online).toBe(false);

		target.dispatch('online');
		expect(status.online).toBe(true);

		target.dispatch('offline');
		expect(status.online).toBe(false);

		stop();
	});

	it('notifie ses abonnés à chaque changement et se désabonne proprement', () => {
		const target = new FakeTarget();
		const status = new NetworkStatus({ target, probe: () => true });
		const seen: boolean[] = [];
		const unsubscribe = status.onChange((online) => seen.push(online));
		const stop = status.start();

		target.dispatch('offline');
		target.dispatch('online');
		expect(seen).toEqual([false, true]);

		unsubscribe();
		target.dispatch('offline');
		expect(seen).toEqual([false, true]);

		stop();
	});

	it('lit la sonde au démarrage pour un chargement déjà hors ligne', () => {
		const target = new FakeTarget();
		const status = new NetworkStatus({ target, probe: () => false });
		const stop = status.start();

		expect(status.online).toBe(false);
		stop();
	});

	it('ne programme aucun minuteur (pas de polling)', () => {
		const interval = spyOn(globalThis, 'setInterval');
		const timeout = spyOn(globalThis, 'setTimeout');
		const target = new FakeTarget();
		const status = new NetworkStatus({ target, probe: () => true });
		const stop = status.start();

		target.dispatch('offline');
		target.dispatch('online');

		expect(interval).not.toHaveBeenCalled();
		expect(timeout).not.toHaveBeenCalled();

		stop();
		interval.mockRestore();
		timeout.mockRestore();
	});
});
