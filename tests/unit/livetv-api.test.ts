import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type BaseItemDtoQueryResult,
	type GuideInfo
} from '../../src/lib/api/index.js';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const USER_ID = 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f';

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'livetv-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

const channel = makeItem({
	Id: 'channel-1',
	Name: 'Beer Lover TV',
	Type: 'TvChannel',
	MediaType: 'Video',
	ChannelNumber: '101',
	CurrentProgram: { Id: 'program-current', Name: 'Le journal', Type: 'LiveTvProgram' }
});

describe('client API — Live TV', () => {
	it('getLiveTvChannels appelle /LiveTv/Channels avec les paramètres du guide', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					Items: [channel],
					TotalRecordCount: 1,
					StartIndex: 0
				} satisfies BaseItemDtoQueryResult);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getLiveTvChannels({
			userId: USER_ID,
			startIndex: 0,
			limit: 500,
			addCurrentProgram: false,
			enableUserData: false,
			enableImageTypes: ['Primary']
		});

		const url = new URL(requestedUrl);
		expect(result.Items?.[0]?.Name).toBe('Beer Lover TV');
		expect(url.pathname).toBe('/LiveTv/Channels');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(url.searchParams.get('limit')).toBe('500');
		expect(url.searchParams.getAll('enableImageTypes').join(',')).toBe('Primary');
		expect(url.searchParams.get('addCurrentProgram')).toBe('false');
		expect(traces.at(-1)?.path).toBe('/LiveTv/Channels');
	});

	it('getLiveTvPrograms envoie la fenêtre temporelle et le tri de la référence', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Programs`, ({ request }) => {
				requestedUrl = request.url;
				return HttpResponse.json({
					Items: [
						makeItem({
							Id: 'program-1',
							Name: 'Le journal',
							Type: 'LiveTvProgram',
							ChannelId: 'channel-1',
							StartDate: '2026-12-03T20:00:00.000Z',
							EndDate: '2026-12-03T21:00:00.000Z'
						})
					],
					TotalRecordCount: 1,
					StartIndex: 0
				} satisfies BaseItemDtoQueryResult);
			})
		);

		const { client, traces } = createHarness();
		const result = await client.getLiveTvPrograms({
			userId: USER_ID,
			channelIds: ['channel-1'],
			minEndDate: '2026-12-03T20:00:01.000Z',
			maxStartDate: '2026-12-04T19:59:58.000Z',
			enableImages: false,
			imageTypeLimit: 1,
			sortBy: ['StartDate'],
			enableTotalRecordCount: false,
			enableUserData: false
		});

		const url = new URL(requestedUrl);
		expect(result.Items?.[0]?.ChannelId).toBe('channel-1');
		expect(url.pathname).toBe('/LiveTv/Programs');
		expect(url.searchParams.get('userId')).toBe(USER_ID);
		expect(url.searchParams.getAll('channelIds').join(',')).toBe('channel-1');
		expect(url.searchParams.get('minEndDate')).toBe('2026-12-03T20:00:01.000Z');
		expect(url.searchParams.get('maxStartDate')).toBe('2026-12-04T19:59:58.000Z');
		expect(url.searchParams.getAll('sortBy').join(',')).toBe('StartDate');
		expect(url.searchParams.get('enableTotalRecordCount')).toBe('false');
		expect(traces.at(-1)?.path).toBe('/LiveTv/Programs');
	});

	it('getLiveTvGuideInfo lit les bornes du guide', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/GuideInfo`, () =>
				HttpResponse.json({
					StartDate: '2026-11-20T00:00:00.000Z',
					EndDate: '2026-12-20T00:00:00.000Z'
				} satisfies GuideInfo)
			)
		);

		const { client, traces } = createHarness();
		const info = await client.getLiveTvGuideInfo();

		expect(info.StartDate).toBe('2026-11-20T00:00:00.000Z');
		expect(info.EndDate).toBe('2026-12-20T00:00:00.000Z');
		expect(traces.at(-1)?.path).toBe('/LiveTv/GuideInfo');
	});

	it('rend un résultat vide sans erreur quand le serveur n’a aucun tuner', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/LiveTv/Channels`, () =>
				HttpResponse.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
			)
		);

		const { client } = createHarness();
		const result = await client.getLiveTvChannels();

		expect(result.Items).toEqual([]);
		expect(result.TotalRecordCount).toBe(0);
	});
});
