import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import type { LogFile } from '@jellyfin/sdk/lib/generated-client/models/log-file';

import { createJellyfinApiClient } from '#lib/api/index.js';
import {
	createLogFileStore,
	createLogsStore,
	DEFAULT_LOG_SORT,
	nextLogSort,
	sortLogFiles,
	splitLogLevel
} from '#lib/logs/store.svelte.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'logs-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'logs-store-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

const LOGS: LogFile[] = [
	{ Name: 'log_20261201.log', Size: 300, DateModified: '2026-12-01T04:05:00.0000000Z' },
	{ Name: 'log_20261203.log', Size: 100, DateModified: '2026-12-03T04:05:00.0000000Z' },
	{ Name: 'log_20261202.log', Size: 200, DateModified: '2026-12-02T04:05:00.0000000Z' }
];

describe('tri des journaux', () => {
	it('trie par date décroissante par défaut', () => {
		expect(sortLogFiles(LOGS, DEFAULT_LOG_SORT).map((log) => log.Name)).toEqual([
			'log_20261203.log',
			'log_20261202.log',
			'log_20261201.log'
		]);
	});

	it('trie par nom, taille et date dans les deux sens', () => {
		expect(sortLogFiles(LOGS, { key: 'name', direction: 'asc' }).map((log) => log.Size)).toEqual([
			300, 200, 100
		]);
		expect(sortLogFiles(LOGS, { key: 'size', direction: 'desc' }).map((log) => log.Size)).toEqual([
			300, 200, 100
		]);
		expect(
			sortLogFiles(LOGS, { key: 'modified', direction: 'asc' }).map((log) => log.Name)
		).toEqual(['log_20261201.log', 'log_20261202.log', 'log_20261203.log']);
	});

	it('place les valeurs absentes ou invalides en fin de tri', () => {
		const withMissing: LogFile[] = [
			{ Name: 'sans-date.log' },
			{ Name: 'date-invalide.log', DateModified: 'pas-une-date' },
			{ Name: 'recent.log', DateModified: '2026-12-03T00:00:00.000Z' }
		];

		expect(sortLogFiles(withMissing, DEFAULT_LOG_SORT).map((log) => log.Name)).toEqual([
			'recent.log',
			'sans-date.log',
			'date-invalide.log'
		]);
	});
});

describe('bascule de tri', () => {
	it('inverse le sens sur la même colonne et repart en ascendant sur une autre', () => {
		const first = nextLogSort(DEFAULT_LOG_SORT, 'modified');
		expect(first).toEqual({ key: 'modified', direction: 'asc' });

		expect(nextLogSort(first, 'name')).toEqual({ key: 'name', direction: 'asc' });
		expect(nextLogSort({ key: 'size', direction: 'asc' }, 'modified')).toEqual({
			key: 'modified',
			direction: 'desc'
		});
	});
});

describe('niveaux de journal', () => {
	it('isole le niveau des lignes Jellyfin, sans perdre le texte', () => {
		const info = splitLogLevel('[2026-12-03 04:00:00.000] [INF] message');
		expect(info).toEqual({
			prefix: '[2026-12-03 04:00:00.000] ',
			level: 'INF',
			rest: ' message'
		});
		expect(info.prefix + `[${info.level}]` + info.rest).toBe(
			'[2026-12-03 04:00:00.000] [INF] message'
		);
	});

	it('reconnaît WRN, ERR et DBG', () => {
		for (const level of ['WRN', 'ERR', 'DBG']) {
			expect(splitLogLevel(`[2026-12-03] [${level}] texte`).level).toBe(level);
		}
	});

	it('laisse intactes les lignes sans niveau', () => {
		expect(splitLogLevel('    at Foo.Bar()')).toEqual({
			prefix: '',
			level: null,
			rest: '    at Foo.Bar()'
		});
	});
});

describe('store de la liste des journaux', () => {
	it('charge les fichiers, distingue le vide et l’erreur', async () => {
		let files: LogFile[] = LOGS;
		let failing = false;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () =>
				failing
					? new HttpResponse(null, { status: 500 })
					: HttpResponse.json(files)
			)
		);

		const store = createLogsStore({ client: makeClient() });
		expect(store.status).toBe('idle');

		await store.load();
		expect(store.status).toBe('ready');
		expect(store.items).toHaveLength(3);

		files = [];
		await store.load();
		expect(store.status).toBe('empty');

		failing = true;
		await store.load();
		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
	});

	it('ignore une réponse après destroy', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Logs`, () => HttpResponse.json(LOGS)));

		const store = createLogsStore({ client: makeClient() });
		const loading = store.load();
		store.destroy();
		await loading;

		expect(store.status).toBe('loading');
		expect(store.items).toEqual([]);
	});
});

describe('store d’un fichier de journal', () => {
	it('charge le texte brut puis expose une erreur notFound si le fichier disparaît', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, ({ request }) => {
				const name = new URL(request.url).searchParams.get('name');
				if (name === 'disparu.log') return new HttpResponse(null, { status: 404 });
				return new HttpResponse('ligne 1\nligne 2\n', {
					headers: { 'Content-Type': 'text/plain; charset=utf-8' }
				});
			})
		);

		const store = createLogFileStore({ client: makeClient(), name: 'log_20261203.log' });
		await store.load();

		expect(store.status).toBe('ready');
		expect(store.content).toBe('ligne 1\nligne 2\n');
		expect(store.error).toBeNull();

		const missing = createLogFileStore({ client: makeClient(), name: 'disparu.log' });
		await missing.load();

		expect(missing.status).toBe('error');
		expect((missing.error as { kind?: string }).kind).toBe('notFound');
		expect(missing.content).toBe('');
	});

	it('télécharge les octets exacts du fichier', async () => {
		const bytes = new Uint8Array([0x41, 0x0a, 0x42, 0xff]);
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Logs/Log`, () =>
				new HttpResponse(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
			)
		);

		const store = createLogFileStore({ client: makeClient(), name: 'log.bin' });
		const downloaded = await store.download();

		expect(Array.from(new Uint8Array(downloaded))).toEqual(Array.from(bytes));
	});

	it('ne fait rien sans client résolu', async () => {
		const store = createLogFileStore({ client: null, name: 'log.log' });
		await store.load();

		expect(store.status).toBe('idle');
	});
});
