import { describe, expect, it } from 'bun:test';

import type { StorageLike } from '#lib/connection/index.js';
import {
	PLAYBACK_QUEUE_STORAGE_KEY,
	PlaybackQueue,
	type RepeatMode
} from '#lib/playback/playback-queue.svelte.js';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
	readonly data: Map<string, string>;
} {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			data.set(key, value);
		},
		removeItem: (key) => {
			data.delete(key);
		}
	};
}

/** Générateur linéaire congruentiel : mêmes tirages à chaque exécution. */
function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

function ids(count: number, prefix = 'track'): string[] {
	return Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}`);
}

function queueOf(count: number, options: { seed?: number; storage?: StorageLike | null } = {}) {
	const queue = new PlaybackQueue({
		storage: options.storage ?? null,
		random: seeded(options.seed ?? 1)
	});
	queue.enqueue(ids(count));
	return queue;
}

describe('file de lecture — opérations de base', () => {
	it('démarre vide : pas d’index, pas d’élément courant', () => {
		const queue = new PlaybackQueue({ storage: null });

		expect(queue.items).toEqual([]);
		expect(queue.index).toBe(-1);
		expect(queue.current).toBeNull();
		expect(queue.next()).toBeNull();
		expect(queue.previous()).toBeNull();
	});

	it('enqueue remplit la file et sélectionne le premier élément', () => {
		const queue = new PlaybackQueue({ storage: null });

		queue.enqueue(['a', 'b']);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['a', 'b']);
		expect(queue.index).toBe(0);
		expect(queue.currentItemId).toBe('a');

		queue.enqueue(['c']);
		expect(queue.index).toBe(0);
		expect(queue.currentItemId).toBe('a');
	});

	it('enqueueNext insère juste après l’élément courant', () => {
		const queue = queueOf(3);
		queue.setIndex(1);

		queue.enqueueNext(['x', 'y']);
		expect(queue.items.map((entry) => entry.itemId)).toEqual([
			'track-1',
			'track-2',
			'x',
			'y',
			'track-3'
		]);
		expect(queue.currentItemId).toBe('track-2');
		expect(queue.next()?.itemId).toBe('x');
	});

	it('enqueueNext sur une file vide choisit le premier élément', () => {
		const queue = new PlaybackQueue({ storage: null });

		queue.enqueueNext(['a']);
		expect(queue.index).toBe(0);
		expect(queue.currentItemId).toBe('a');
	});

	it('remove avant, sur et après l’élément courant ajuste l’index', () => {
		const queue = queueOf(4);
		queue.setIndex(2);

		queue.remove(0);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['track-2', 'track-3', 'track-4']);
		expect(queue.currentItemId).toBe('track-3');
		expect(queue.index).toBe(1);

		queue.remove(2);
		expect(queue.currentItemId).toBe('track-3');
		expect(queue.index).toBe(1);

		queue.remove(1);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['track-2']);
		expect(queue.index).toBe(0);
		expect(queue.currentItemId).toBe('track-2');
	});

	it('remove du dernier élément courant recule l’index', () => {
		const queue = queueOf(2);
		queue.setIndex(1);

		queue.remove(1);
		expect(queue.index).toBe(0);
		expect(queue.currentItemId).toBe('track-1');

		queue.remove(0);
		expect(queue.index).toBe(-1);
		expect(queue.current).toBeNull();
	});

	it('remove par identifiant retire la première occurrence', () => {
		const queue = new PlaybackQueue({ storage: null });
		queue.enqueue(['a', 'b']);

		expect(queue.remove('a')?.itemId).toBe('a');
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['b']);
		expect(queue.remove('inconnu')).toBeNull();
	});

	it('move réordonne et garde l’élément courant', () => {
		const queue = queueOf(4);
		queue.setIndex(1);

		expect(queue.move(0, 2)).toBe(true);
		expect(queue.items.map((entry) => entry.itemId)).toEqual([
			'track-2',
			'track-3',
			'track-1',
			'track-4'
		]);
		expect(queue.currentItemId).toBe('track-2');
		expect(queue.index).toBe(0);

		expect(queue.move(2, 0)).toBe(true);
		expect(queue.items.map((entry) => entry.itemId)).toEqual([
			'track-1',
			'track-2',
			'track-3',
			'track-4'
		]);
		expect(queue.currentItemId).toBe('track-2');
		expect(queue.index).toBe(1);
	});

	it('move hors bornes ou sur place ne change rien', () => {
		const queue = queueOf(3);
		queue.setIndex(1);

		expect(queue.move(1, 1)).toBe(false);
		expect(queue.move(0, 3)).toBe(false);
		expect(queue.move(-1, 0)).toBe(false);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['track-1', 'track-2', 'track-3']);
	});

	it('clear vide la file, clear(true) garde l’élément courant en tête', () => {
		const queue = queueOf(3);
		queue.setIndex(1);

		queue.clear(true);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['track-2']);
		expect(queue.index).toBe(0);

		queue.clear();
		expect(queue.items).toEqual([]);
		expect(queue.index).toBe(-1);
	});

	it('replace remplace la file et revient aux réglages de la référence', () => {
		const queue = queueOf(3);
		queue.setRepeat('all');
		queue.setShuffle(true);

		queue.replace(['x', 'y', 'z'], { startIndex: 2 });

		expect(queue.items.map((entry) => entry.itemId)).toEqual(['x', 'y', 'z']);
		expect(queue.index).toBe(2);
		expect(queue.repeat).toBe('none');
		expect(queue.shuffled).toBe(false);
	});

	it('replace avec shuffle démarre la file mélangée', () => {
		const queue = new PlaybackQueue({ storage: null, random: () => 0.99 });
		queue.replace(ids(6), { shuffle: true });

		expect(queue.shuffled).toBe(true);
		expect(queue.items).toHaveLength(6);
	});
});

describe('file de lecture — next, previous, repeat', () => {
	it('next avance et s’arrête à la fin sans repeat', () => {
		const queue = queueOf(3);

		expect(queue.next()?.itemId).toBe('track-2');
		expect(queue.next()?.itemId).toBe('track-3');
		expect(queue.next()).toBeNull();
		expect(queue.index).toBe(2);
	});

	it('repeat all revient au début après la dernière piste', () => {
		const queue = queueOf(3);
		queue.setRepeat('all');
		queue.setIndex(2);

		expect(queue.next()?.itemId).toBe('track-1');
		expect(queue.index).toBe(0);
	});

	it('repeat one rejoue la même piste, sauf en mode forcé', () => {
		const queue = queueOf(3);
		queue.setRepeat('one');
		queue.setIndex(1);

		expect(queue.next()?.itemId).toBe('track-2');
		expect(queue.index).toBe(1);

		expect(queue.next({ force: true })?.itemId).toBe('track-3');
		expect(queue.index).toBe(2);
	});

	it('cycleRepeat parcourt none → all → one → none', () => {
		const queue = queueOf(2);

		expect(queue.cycleRepeat()).toBe('all');
		expect(queue.cycleRepeat()).toBe('one');
		expect(queue.cycleRepeat()).toBe('none');
	});

	it('previous recule et reste au début sans repeat', () => {
		const queue = queueOf(3);
		queue.setIndex(2);

		expect(queue.previous()?.itemId).toBe('track-2');
		expect(queue.previous()?.itemId).toBe('track-1');
		expect(queue.previous()).toBeNull();
		expect(queue.index).toBe(0);
	});

	it('previous au début avec repeat all revient à la fin', () => {
		const queue = queueOf(3);
		queue.setRepeat('all');

		expect(queue.previous()?.itemId).toBe('track-3');
		expect(queue.index).toBe(2);
	});

	it('previous en repeat one reste sur la piste précédente', () => {
		const queue = queueOf(3);
		queue.setRepeat('one');
		queue.setIndex(1);

		expect(queue.previous()?.itemId).toBe('track-1');
	});

	it('changer de piste remet la position à zéro', () => {
		const queue = queueOf(3);
		queue.setPositionTicks(12_000_000);

		queue.next();
		expect(queue.positionTicks).toBe(0);

		queue.setPositionTicks(9_000_000);
		queue.previous();
		expect(queue.positionTicks).toBe(0);

		queue.setPositionTicks(9_000_000);
		queue.setIndex(2);
		expect(queue.positionTicks).toBe(0);
	});

	it('setIndex hors bornes est ignoré et vide la file quand index < 0', () => {
		const queue = queueOf(2);

		expect(queue.setIndex(5)).toBe(false);
		expect(queue.index).toBe(0);

		expect(queue.setIndex(-1)).toBe(true);
		expect(queue.index).toBe(-1);
		expect(queue.current).toBeNull();
	});
});

describe('file de lecture — aléatoire sans oubli', () => {
	it('aucune piste répétée avant épuisement, et aucune oubliée (200 tirages)', () => {
		const total = 10;

		for (let seed = 1; seed <= 200; seed += 1) {
			const queue = queueOf(total, { seed });
			queue.setShuffle(true);

			const seen = [queue.currentItemId];
			let next = queue.next();
			while (next) {
				seen.push(next.itemId);
				next = queue.next();
			}

			expect(new Set(seen).size).toBe(total);
			expect(seen).toHaveLength(total);
			expect([...seen].sort()).toEqual(ids(total).sort());
		}
	});

	it('repeat all ouvre un nouveau cycle complet, sans répéter immédiatement', () => {
		const queue = queueOf(4, { seed: 7 });
		queue.setShuffle(true);
		queue.setRepeat('all');

		let cycleStart = queue.currentItemId ?? '';

		for (let cycle = 0; cycle < 3; cycle += 1) {
			const seen: string[] = [cycleStart];

			for (let step = 0; step < 3; step += 1) {
				const item = queue.next();
				expect(item).not.toBeNull();
				seen.push(item!.itemId);
			}

			expect(new Set(seen).size).toBe(4);

			// Le prochain `next` ouvre le cycle suivant, sur une autre piste.
			const opening = queue.next();
			expect(opening).not.toBeNull();
			expect(opening!.itemId).not.toBe(seen[seen.length - 1]);
			cycleStart = opening!.itemId;
		}
	});

	it('previous revient sur la piste réellement jouée avant', () => {
		const queue = queueOf(8, { seed: 42 });
		queue.setShuffle(true);

		const first = queue.currentItemId;
		const second = queue.next()?.itemId;
		const third = queue.next()?.itemId;

		expect(second).toBeDefined();
		expect(queue.previous()?.itemId).toBe(second as string);
		expect(first).not.toBeNull();
		expect(queue.previous()?.itemId).toBe(first as string);
		expect(queue.previous()).toBeNull();
		expect(third).not.toBeUndefined();
	});

	it('désactiver le shuffle retrouve l’ordre initial et l’index courant', () => {
		const queue = queueOf(5, { seed: 3 });
		queue.setShuffle(true);
		queue.next();
		queue.next();
		const current = queue.currentItemId;

		queue.setShuffle(false);

		expect(queue.items.map((entry) => entry.itemId)).toEqual(ids(5));
		expect(current).not.toBeNull();
		expect(queue.items[queue.index]?.itemId).toBe(current as string);
	});

	it('une piste ajoutée en cours de cycle est jouée exactement une fois', () => {
		const queue = queueOf(4, { seed: 11 });
		queue.setShuffle(true);

		const first = queue.currentItemId ?? '';
		queue.next();
		queue.enqueue(['nouvelle']);

		const seen = new Set<string>([first, queue.currentItemId ?? '']);
		let next = queue.next();
		while (next) {
			seen.add(next.itemId);
			next = queue.next();
		}

		expect(seen.has('nouvelle')).toBe(true);
		expect([...seen].sort()).toEqual([...ids(4), 'nouvelle'].sort());
	});

	it('une piste retirée en cours de cycle n’est jamais rejouée', () => {
		const queue = queueOf(5, { seed: 5 });
		queue.setShuffle(true);
		queue.next();

		const victim = queue.items.find((entry) => entry.itemId !== queue.currentItemId)!.itemId;
		queue.remove(victim);

		const seen = [queue.currentItemId];
		let next = queue.next();
		while (next) {
			seen.push(next.itemId);
			next = queue.next();
		}

		expect(seen).not.toContain(victim);
		expect(new Set(seen).size).toBe(seen.length);
	});

	it('shuffle sur une file d’un seul élément ne boucle pas', () => {
		const queue = new PlaybackQueue({ storage: null });
		queue.enqueue(['solo']);
		queue.setShuffle(true);

		expect(queue.next()).toBeNull();

		queue.setRepeat('all');
		expect(queue.next()?.itemId).toBe('solo');
	});
});

describe('file de lecture — persistance', () => {
	it('la file, l’index et les réglages survivent à un rechargement', () => {
		const storage = memoryStorage();
		const first = new PlaybackQueue({ storage, userId: 'user-1' });
		first.enqueue(ids(4));
		first.setIndex(2);
		first.setRepeat('all');
		first.setShuffle(true);
		first.setPositionTicks(42_000_000, true);

		const second = new PlaybackQueue({ storage, userId: 'user-1' });

		expect(second.items.map((entry) => entry.itemId)).toEqual(ids(4));
		expect(second.index).toBe(2);
		expect(second.currentItemId).toBe('track-3');
		expect(second.repeat).toBe('all');
		expect(second.shuffled).toBe(true);
		expect(second.positionTicks).toBe(42_000_000);
	});

	it('écrit sous la clé documentée, et rien pour une file vide', () => {
		const storage = memoryStorage();
		const queue = new PlaybackQueue({ storage });

		queue.enqueue(['a']);
		expect(storage.data.has(PLAYBACK_QUEUE_STORAGE_KEY)).toBe(true);

		queue.clear();
		expect(storage.data.has(PLAYBACK_QUEUE_STORAGE_KEY)).toBe(false);
	});

	it('une valeur corrompue ou d’une autre version rend une file vide', () => {
		const key = PLAYBACK_QUEUE_STORAGE_KEY;
		const corrupt = memoryStorage({ [key]: '{pas du json' });
		expect(new PlaybackQueue({ storage: corrupt }).items).toEqual([]);

		const future = memoryStorage({
			[key]: JSON.stringify({ version: 99, items: ['a'], index: 0 })
		});
		expect(new PlaybackQueue({ storage: future }).items).toEqual([]);

		const outOfRange = memoryStorage({
			[key]: JSON.stringify({ version: 1, items: ['a', 'b'], index: 8 })
		});
		expect(new PlaybackQueue({ storage: outOfRange }).items).toEqual([]);
	});

	it('les files de deux utilisateurs ne se mélangent pas', () => {
		const storage = memoryStorage();

		const one = new PlaybackQueue({ storage, userId: 'user-1' });
		one.enqueue(['a']);

		const two = new PlaybackQueue({ storage, userId: 'user-2' });
		expect(two.items).toEqual([]);

		two.enqueue(['b']);
		expect(new PlaybackQueue({ storage, userId: 'user-1' }).items[0]?.itemId).toBe('a');
		expect(new PlaybackQueue({ storage, userId: 'user-2' }).items[0]?.itemId).toBe('b');
	});

	it('persiste repeat et shuffle sous forme de valeurs de la référence', () => {
		const storage = memoryStorage();
		const queue = new PlaybackQueue({ storage });
		queue.enqueue(['a', 'b']);

		queue.setRepeat('one' as RepeatMode);
		const raw = JSON.parse(storage.data.get(PLAYBACK_QUEUE_STORAGE_KEY) ?? '{}');

		expect(raw).toMatchObject({ version: 1, items: ['a', 'b'], index: 0, repeat: 'one' });
	});
});
