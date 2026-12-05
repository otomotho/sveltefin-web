import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type BaseItemDto
} from '../../src/lib/api/index.js';
import { createLiveTvStore } from '../../src/lib/livetv/store.svelte.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';
const DAY_MS = 86_400_000;

function localDate(hours: number, minutes = 0): Date {
	return new Date(2026, 11, 3, hours, minutes, 0, 0);
}

const NOW = localDate(20, 15).getTime();

function channel(id: string, name: string, number: string): BaseItemDto {
	return makeItem({
		Id: id,
		Name: name,
		Type: 'TvChannel',
		MediaType: 'Video',
		ChannelNumber: number
	});
}

function program(
	id: string,
	channelId: string,
	name: string,
	start: Date,
	end: Date
): BaseItemDto {
	return makeItem({
		Id: id,
		Name: name,
		Type: 'LiveTvProgram',
		ChannelId: channelId,
		StartDate: start.toISOString(),
		EndDate: end.toISOString()
	});
}

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
	readonly programQueries: URL[];
	readonly requests: string[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const programQueries: URL[] = [];
	const requests: string[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () => {
			requests.push('guide');
			return HttpResponse.json({
				StartDate: localDate(0, 0).toISOString(),
				EndDate: new Date(localDate(0, 0).getTime() + 7 * DAY_MS).toISOString()
			});
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () => {
			requests.push('channels');
			return HttpResponse.json({
				Items: [channel('channel-1', 'Beer Lover TV', '101')],
				TotalRecordCount: 1,
				StartIndex: 0
			});
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs/Recommended`, ({ request }) => {
			requests.push('recommended');
			programQueries.push(new URL(request.url));
			return HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
		}),
		http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, ({ request }) => {
			requests.push('programs');
			programQueries.push(new URL(request.url));
			return HttpResponse.json({
				Items: [
					program(
						'program-current',
						'channel-1',
						'Le journal',
						localDate(20, 0),
						localDate(21, 0)
					),
					program(
						'program-next',
						'channel-1',
						'Film du soir',
						localDate(21, 0),
						localDate(22, 30)
					)
				],
				TotalRecordCount: 2,
				StartIndex: 0
			});
		})
	);

	return { client, traces, programQueries, requests };
}

describe('store Live TV', () => {
	it('charge les chaînes puis le programme en cours et le suivant', async () => {
		const harness = createHarness();
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.channels).toHaveLength(1);
		expect(store.entries[0]?.channel.Name).toBe('Beer Lover TV');
		expect(store.entries[0]?.current?.Name).toBe('Le journal');
		expect(store.entries[0]?.next?.Name).toBe('Film du soir');
		// Sections d'accueil et guide sont demandés en parallèle : on compte les
		// appels, l'ordre n'est pas un contrat.
		expect(harness.requests.filter((request) => request === 'guide')).toHaveLength(1);
		expect(harness.requests.filter((request) => request === 'channels')).toHaveLength(1);
		expect(harness.requests.filter((request) => request === 'recommended')).toHaveLength(1);
		// Guide + cinq sections (`hasAired=false`).
		expect(harness.requests.filter((request) => request === 'programs')).toHaveLength(6);
	});

	it('garde une chaîne sans programme, sans erreur', async () => {
		const harness = createHarness();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.programsStatus).toBe('ready');
		expect(store.entries[0]?.current).toBeNull();
		expect(store.entries[0]?.next).toBeNull();
		expect(store.programsFor('channel-1')).toEqual([]);
	});

	it('demande les programmes sur la fenêtre exacte de la référence', async () => {
		const harness = createHarness();
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		// Le guide est la seule requête `/LiveTv/Programs` bornée dans le temps ;
		// les sections d'accueil n'ont pas de `minEndDate`.
		const query = harness.programQueries.find(
			(candidate) => candidate.searchParams.get('minEndDate') !== null
		);
		const slot = localDate(20, 0);
		expect(query?.searchParams.get('minEndDate')).toBe(
			new Date(slot.getTime() + 1_000).toISOString()
		);
		expect(query?.searchParams.get('maxStartDate')).toBe(
			new Date(slot.getTime() + DAY_MS - 2_000).toISOString()
		);
	});

	it('passe en état vide sans demander de programmes quand aucune chaîne n’est configurée', async () => {
		const harness = createHarness();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () => {
				harness.requests.push('channels');
				return HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 });
			})
		);
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		expect(store.status).toBe('empty');
		expect(store.channels).toEqual([]);
		expect(store.programs).toEqual([]);
		expect(harness.requests).not.toContain('programs');
		expect(harness.traces.some((trace) => trace.path === '/LiveTv/Programs')).toBe(false);
	});

	it('expose une erreur quand le chargement des chaînes échoue', async () => {
		const harness = createHarness();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		expect(store.status).toBe('error');
		expect(store.error).not.toBeNull();
	});

	it('recharge les programmes quand on change de jour', async () => {
		const harness = createHarness();
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();
		await store.selectDate(new Date(2026, 11, 4, 0, 0, 0, 0));

		const query = harness.programQueries.at(-1);
		const slot = new Date(2026, 11, 4, 0, 0, 0, 0);
		expect(store.selectedDate.getDate()).toBe(4);
		expect(query?.searchParams.get('minEndDate')).toBe(
			new Date(slot.getTime() + 1_000).toISOString()
		);
		expect(store.programs).toHaveLength(2);
	});

	it('reste utilisable quand GuideInfo est indisponible (bornes locales)', async () => {
		const harness = createHarness();
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () =>
				HttpResponse.json({ message: 'absent' }, { status: 404 })
			)
		);
		const store = createLiveTvStore({
			client: harness.client,
			userId: USER_ID,
			now: () => NOW
		});

		await store.load();

		expect(store.status).toBe('ready');
		expect(store.guideInfo).toBeNull();
		expect(store.days.length).toBeGreaterThan(0);
	});
});
