import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type JellyfinApiClient } from '../../src/lib/api/index.js';
import { fetchFolderTrail } from '../../src/lib/media-list/trail.js';
import { makeItem } from '../factories/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

function client(): JellyfinApiClient {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'trail-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function serveTree(items: Record<string, ReturnType<typeof makeItem>>): string[] {
	const requested: string[] = [];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Items/:itemId`, ({ params, request }) => {
			const id = String(params.itemId);
			requested.push(new URL(request.url()).pathname);
			const item = items[id];
			if (!item) return new HttpResponse(null, { status: 404 });
			return HttpResponse.json(item);
		})
	);

	return requested;
}

describe('fil d’Ariane des dossiers', () => {
	it('remonte la chaîne ParentId, de la racine au dossier courant', async () => {
		const library = makeItem({
			Id: 'library-1',
			Name: 'Vidéos',
			Type: 'CollectionFolder',
			IsFolder: true,
			ParentId: undefined
		});
		const folder = makeItem({
			Id: 'folder-a',
			Name: 'Saga',
			Type: 'Folder',
			IsFolder: true,
			ParentId: 'library-1'
		});
		const current = makeItem({
			Id: 'folder-b',
			Name: 'Années 90',
			Type: 'Folder',
			IsFolder: true,
			ParentId: 'folder-a'
		});

		const requested = serveTree({ 'library-1': library, 'folder-a': folder });

		const trail = await fetchFolderTrail(client(), USER_ID, current);

		expect(trail).toEqual([
			{ id: 'library-1', name: 'Vidéos' },
			{ id: 'folder-a', name: 'Saga' },
			{ id: 'folder-b', name: 'Années 90' }
		]);
		expect(requested).toEqual(['/Items/folder-a', '/Items/library-1']);
	});

	it('s’arrête sur un cycle sans boucler', async () => {
		const a = makeItem({ Id: 'a', Name: 'A', ParentId: 'b', IsFolder: true });
		const b = makeItem({ Id: 'b', Name: 'B', ParentId: 'a', IsFolder: true });

		serveTree({ a, b });

		const trail = await fetchFolderTrail(client(), USER_ID, a);

		expect(trail.map((crumb) => crumb.id)).toEqual(['b', 'a']);
	});

	it('un parent inaccessible ne casse pas le fil', async () => {
		const current = makeItem({ Id: 'orphan', Name: 'Orphelin', ParentId: 'gone' });
		serveTree({});

		const trail = await fetchFolderTrail(client(), USER_ID, current);

		expect(trail).toEqual([{ id: 'orphan', name: 'Orphelin' }]);
	});
});
