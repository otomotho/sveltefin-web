import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import type { LogFile } from '@jellyfin/sdk/lib/generated-client/models/log-file';

import type { ApiRequestError, ApiTraceEntry } from '../../src/lib/api/index.js';
import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const DEVICE = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' };
const LOG_NAME = 'log_20261203.log';

const logFiles: LogFile[] = [
	{ Name: 'log_20261202.log', Size: 2048, DateModified: '2026-12-02T04:05:00.0000000Z' },
	{ Name: LOG_NAME, Size: 1_048_576, DateModified: '2026-12-03T04:05:00.0000000Z' }
];

function createHarness() {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'token',
		deviceInfo: DEVICE,
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});
	return { client, traces };
}

async function captureError(promise: Promise<unknown>): Promise<ApiRequestError> {
	try {
		await promise;
	} catch (caught) {
		return caught as ApiRequestError;
	}
	throw new Error('La requête devait échouer mais elle a réussi.');
}

describe('client API — journaux du serveur', () => {
	it('liste les fichiers de log et trace GET /System/Logs', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => HttpResponse.json(logFiles)));

		const { client, traces } = createHarness();
		const files = await client.getServerLogs();

		expect(files).toEqual(logFiles);
		expect(traces).toEqual([
			expect.objectContaining({
				method: 'GET',
				path: '/System/Logs',
				query: {},
				status: 200
			})
		]);
	});

	it('lit un fichier avec le paramètre name exact et rend le texte brut', async () => {
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse('[12:00:00] [INF] serveur prêt', {
					headers: { 'Content-Type': 'text/plain; charset=utf-8' }
				});
			})
		);

		const { client, traces } = createHarness();
		const content = await client.getLogFile(LOG_NAME);

		expect(content).toBe('[12:00:00] [INF] serveur prêt');
		expect(query?.get('name')).toBe(LOG_NAME);
		expect(traces).toEqual([
			expect.objectContaining({
				method: 'GET',
				path: '/System/Logs/Log',
				query: { name: LOG_NAME },
				status: 200
			})
		]);
	});

	it('rend une erreur notFound quand le fichier a été supprimé', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, () => new HttpResponse(null, { status: 404 }))
		);

		const { client } = createHarness();
		const error = await captureError(client.getLogFile('disparu.log'));

		expect(error.kind).toBe('notFound');
		expect(error.status).toBe(404);
		expect(error.path).toBe('/System/Logs/Log');
	});

	it('télécharge les octets bruts du fichier sans passer par le texte décodé', async () => {
		const bytes = new Uint8Array([0x6c, 0x6f, 0x67, 0x0a, 0xff, 0x00]);
		let query: URLSearchParams | undefined;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, ({ request }) => {
				query = new URL(request.url).searchParams;
				return new HttpResponse(bytes, {
					headers: { 'Content-Type': 'application/octet-stream' }
				});
			})
		);

		const { client, traces } = createHarness();
		const downloaded = await client.downloadLogFile(LOG_NAME);

		expect(Array.from(new Uint8Array(downloaded))).toEqual(Array.from(bytes));
		expect(query?.get('name')).toBe(LOG_NAME);
		expect(traces[0]).toMatchObject({
			method: 'GET',
			path: '/System/Logs/Log',
			query: { name: LOG_NAME },
			status: 200
		});
	});
});
