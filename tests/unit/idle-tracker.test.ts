import { describe, expect, it } from 'bun:test';

import { IDLE_EVENTS, IdleTracker } from '../../src/lib/input/idle.js';

/** Fenêtre factice : elle enregistre réellement les écouteurs. */
function fakeWindow() {
	const listeners = new Map<string, Set<EventListener>>();
	const target = {
		addEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions) {
			expect(options?.capture).toBe(true);
			const set = listeners.get(type) ?? new Set();
			set.add(listener);
			listeners.set(type, set);
		},
		removeEventListener(type: string, listener: EventListener) {
			listeners.get(type)?.delete(listener);
		},
		dispatch(type: string) {
			for (const listener of listeners.get(type) ?? []) {
				listener(new Event(type));
			}
		},
		has(type: string) {
			return (listeners.get(type)?.size ?? 0) > 0;
		},
		total() {
			let count = 0;
			for (const set of listeners.values()) count += set.size;
			return count;
		}
	};

	return target;
}

describe('suivi d’inactivité', () => {
	it('écoute souris, clavier et tactile (réveil à toute entrée)', () => {
		const events: readonly string[] = [
			'pointermove',
			'pointerdown',
			'mousemove',
			'mousedown',
			'keydown',
			'touchstart',
			'touchmove',
			'wheel'
		];
		for (const event of events) {
			expect(IDLE_EVENTS as readonly string[]).toContain(event);
		}
	});

	it('mesure le temps depuis la dernière entrée et se réarme', () => {
		const target = fakeWindow();
		let now = 1_000;
		const tracker = new IdleTracker({ window: target as unknown as Window, now: () => now });

		const stop = tracker.start();
		expect(tracker.idleMs()).toBe(0);

		now += 10_000;
		expect(tracker.idleMs()).toBe(10_000);

		target.dispatch('keydown');
		expect(tracker.idleMs()).toBe(0);

		now += 2_500;
		target.dispatch('touchstart');
		expect(tracker.idleMs()).toBe(0);

		stop();
		expect(target.total()).toBe(0);
	});

	it('prévient les abonnés à chaque entrée', () => {
		const target = fakeWindow();
		const tracker = new IdleTracker({ window: target as unknown as Window, now: () => 42 });
		let calls = 0;

		const stop = tracker.start();
		const unsubscribe = tracker.onActivity(() => {
			calls += 1;
		});

		target.dispatch('pointermove');
		target.dispatch('wheel');
		expect(calls).toBe(2);

		unsubscribe();
		target.dispatch('pointerdown');
		expect(calls).toBe(2);

		stop();
	});

	it('rend le démarrage idempotent et le démontage sans écouteur résiduel', () => {
		const target = fakeWindow();
		const tracker = new IdleTracker({ window: target as unknown as Window, now: () => 0 });

		const stopFirst = tracker.start();
		const stopSecond = tracker.start();
		expect(target.total()).toBe(IDLE_EVENTS.length);

		stopFirst();
		expect(target.total()).toBe(0);
		stopSecond();
		expect(target.total()).toBe(0);
	});
});
