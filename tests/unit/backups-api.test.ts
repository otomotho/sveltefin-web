import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type BackupManifestDto
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const TOKEN = 'backups-session-token';

const MANIFEST: BackupManifestDto = {
	ServerVersion: '10.11.0',
	BackupEngineVersion: '1.0.0',
	DateCreated: '2026-12-01T10:00:00.0000000Z',
	Path: '/var/lib/jellyfin/backups/2026-12-01_10-00-00.zip',
	Options: { Database: true, Metadata: false, Subtitles: true, Trickplay: false }
};

function createHarness(): {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
} {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: TOKEN,
		deviceInfo: { id: 'backups-api-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — sauvegardes', () => {
	it('listBackups lit GET /Backup et rend le tableau nu du serveur', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Backup`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json([MANIFEST]);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.listBackups();

		expect(result).toHaveLength(1);
		expect(result[0]?.Path).toBe(MANIFEST.Path);
		expect(new URL(requestedUrl).pathname).toBe('/Backup');
		expect(new URL(requestedUrl).search).toBe('');
		expect(traces.at(-1)).toMatchObject({ method: 'GET', path: '/Backup', status: 200 });
	});

	it('createBackup envoie POST /Backup avec les options choisies', async () => {
		let method = '';
		let pathname = '';
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Backup/Create`, async ({ request }) => {
				method = request.method();
				pathname = new URL(request.url).pathname;
				body = await request.json();
				return HttpResponse.json(MANIFEST);
			})
		);

		const { client, traces } = createHarness();
		const manifest = await client.createBackup({
			Database: true,
			Metadata: true,
			Subtitles: false,
			Trickplay: false
		});

		expect(manifest.Path).toBe(MANIFEST.Path);
		expect(method).toBe('POST');
		expect(pathname).toBe('/Backup/Create');
		expect(body).toEqual({ Database: true, Metadata: true, Subtitles: false, Trickplay: false });
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Backup/Create',
			status: 200
		});
	});

	it('startRestoreBackup envoie POST /Backup/Restore avec le nom d’archive', async () => {
		let method = '';
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Backup/Restore`, async ({ request }) => {
				method = request.method();
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		const result = await client.startRestoreBackup(MANIFEST.Path);

		// 204 sans corps : Axios rend une chaîne vide, jamais un objet exploitable.
		expect(result).toBeFalsy();
		expect(method).toBe('POST');
		expect(body).toEqual({ ArchiveFileName: MANIFEST.Path });
		expect(traces.at(-1)).toMatchObject({
			method: 'POST',
			path: '/Backup/Restore',
			status: 204
		});
	});

	it('propage une erreur serveur avec le chemin de l’opération', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Backup/Create`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const { client } = createHarness();
		const error = await client.createBackup({ Database: true }).catch((caught: unknown) => caught);

		expect(error).toMatchObject({ kind: 'server', status: 500, path: '/Backup/Create' });
	});
});
