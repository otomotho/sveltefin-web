import { describe, expect, it } from 'bun:test';

import type { BaseItemDto, BaseItemDtoQueryResult } from '#lib/api/index.js';
import {
	INSTANT_MIX_LIMIT,
	applyInstantMix,
	fetchInstantMixItems,
	instantMixParams
} from '#lib/playback/instant-mix.js';
import { PlaybackQueue } from '#lib/playback/playback-queue.svelte.js';

function item(id: string): BaseItemDto {
	return { Id: id, Name: id, Type: 'Audio', MediaType: 'Audio' };
}

function client(items: BaseItemDto[]) {
	const calls: Array<{ itemId: string; params: Record<string, unknown> }> = [];

	return {
		calls,
		getInstantMix(itemId: string, params: Record<string, unknown> = {}) {
			calls.push({ itemId, params });
			return Promise.resolve({
				Items: items,
				TotalRecordCount: items.length
			} as BaseItemDtoQueryResult);
		}
	};
}

describe('instant mix — paramètres et remplacement de file', () => {
	it('envoie exactement UserId et Limit: 200 comme la référence', () => {
		const params = instantMixParams('user-1');

		expect(params).toEqual({ userId: 'user-1', limit: 200 });
		expect(INSTANT_MIX_LIMIT).toBe(200);
	});

	it('appelle getInstantMix avec l’item et les paramètres exacts', async () => {
		const api = client([item('a'), item('b')]);

		const items = await fetchInstantMixItems(api, 'seed-id', 'user-1');

		expect(api.calls).toEqual([{ itemId: 'seed-id', params: { userId: 'user-1', limit: 200 } }]);
		expect(items.map((entry) => entry.Id)).toEqual(['a', 'b']);
	});

	it('un résultat vide renvoie une liste vide sans erreur', async () => {
		const api = client([]);

		expect(await fetchInstantMixItems(api, 'seed-id', 'user-1')).toEqual([]);
	});

	it('remplace entièrement la file, en repartant de la première piste', () => {
		const queue = new PlaybackQueue({ storage: null });
		queue.enqueue(['ancienne-1', 'ancienne-2']);
		queue.setRepeat('all');
		queue.setShuffle(true);

		const applied = applyInstantMix(queue, [item('mix-1'), item('mix-2'), item('mix-3')]);

		expect(applied).toBe(true);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['mix-1', 'mix-2', 'mix-3']);
		expect(queue.index).toBe(0);
		expect(queue.repeat).toBe('none');
		expect(queue.shuffled).toBe(false);
	});

	it('un mix vide laisse la file en place', () => {
		const queue = new PlaybackQueue({ storage: null });
		queue.enqueue(['ancienne']);

		expect(applyInstantMix(queue, [])).toBe(false);
		expect(queue.items.map((entry) => entry.itemId)).toEqual(['ancienne']);
	});
});
