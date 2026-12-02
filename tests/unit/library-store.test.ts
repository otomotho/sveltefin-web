import { describe, expect, it } from 'bun:test';
import { DEMO_USER_ID, itemsResponse } from '../fixtures/api';
import { createLibraryStore } from '../fixtures/library-store.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, jellyfinHandlers, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const ITEMS_URL = `${JELLYFIN_ORIGIN}/Users/${DEMO_USER_ID}/Items`;

// Le store est créé hors composant : les runes de `library-store.svelte.ts` sont
// compilées par bun-plugin-svelte, comme les runes d'un `.svelte` classique.
describe('store branché sur MSW', () => {
	it('passe de idle à ready avec les items du handler par défaut', async () => {
		const store = createLibraryStore(ITEMS_URL);
		expect(store.status).toBe('idle');
		expect(store.items).toEqual([]);

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.error).toBeNull();
		expect(store.items.map((item) => item.Name)).toEqual(
			(itemsResponse.Items ?? []).map((item) => item.Name)
		);
	});

	it('consomme un handler remplacé pour un seul test', async () => {
		server.use(
			jellyfinHandlers.items({
				Items: [makeItem({ Name: 'Item local', Id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' })],
				TotalRecordCount: 1
			})
		);

		const store = createLibraryStore(ITEMS_URL);
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.items.map((item) => item.Name)).toEqual(['Item local']);
	});

	it('passe en error sur un appel non déclaré, sans réseau', async () => {
		const store = createLibraryStore(`${JELLYFIN_ORIGIN}/Users/${DEMO_USER_ID}/Inconnu`);

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).toMatch(/MSW|not handled|Cannot bypass|unhandled/i);
		expect(store.items).toEqual([]);
	});
});
