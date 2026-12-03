import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	sanitizeQuery,
	type ApiTraceEntry
} from '#lib/api/index.js';
import type { PlaybackInfoDto } from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

function createHarness(): {
	client: ReturnType<typeof createJellyfinApiClient>;
	traces: ApiTraceEntry[];
} {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playback-token',
		deviceInfo: { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('couche API — négociation de lecture (ajouts additifs)', () => {
	it('getPostedPlaybackInfo envoie le DTO complet en corps POST et le trace', async () => {
		let received: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Items/:itemId/PlaybackInfo`, async ({ request }) => {
				received = await request.json();
				return HttpResponse.json({ MediaSources: [], PlaySessionId: 'ps' });
			})
		);

		const { client, traces } = createHarness();
		const dto: PlaybackInfoDto = {
			UserId: 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f',
			MaxStreamingBitrate: 140_000_000,
			StartTimeTicks: 10_000_000,
			AudioStreamIndex: 1,
			SubtitleStreamIndex: 2,
			MediaSourceId: 'ms',
			DeviceProfile: { MaxStreamingBitrate: 120_000_000 }
		};

		const response = await client.getPostedPlaybackInfo('item-1', dto);

		expect(received).toEqual(dto);
		expect(response.PlaySessionId).toBe('ps');
		expect(traces).toEqual([
			expect.objectContaining({ method: 'POST', path: '/Items/item-1/PlaybackInfo', status: 200 })
		]);
	});

	it('getBitrateTestBytes renvoie les octets du test de débit', async () => {
		let requestedUrl = '';
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Playback/BitrateTest`, ({ request }) => {
				requestedUrl = request.url;
				return new HttpResponse(new Uint8Array(32), {
					headers: { 'Content-Type': 'application/octet-stream' }
				});
			})
		);

		const { client, traces } = createHarness();
		const bytes = await client.getBitrateTestBytes(32);

		expect(bytes.byteLength).toBe(32);
		expect(new URL(requestedUrl).searchParams.get('size')).toBe('32');
		expect(traces[0]).toMatchObject({ method: 'GET', path: '/Playback/BitrateTest' });
	});
});

describe('couche API — reporting de lecture (#36)', () => {
	it('envoie Playing, Progress puis Stopped avec la position dans le corps', async () => {
		const received: Array<{ path: string; body: unknown }> = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Sessions/Playing`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.json() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Sessions/Playing/Progress`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.json() });
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Sessions/Playing/Stopped`, async ({ request }) => {
				received.push({ path: new URL(request.url).pathname, body: await request.json() });
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client } = createHarness();
		await client.reportPlaybackStart({
			ItemId: 'item-1',
			MediaSourceId: 'ms-1',
			PlaySessionId: 'ps-1',
			PositionTicks: 10_000_000,
			PlayMethod: 'DirectPlay'
		});
		await client.reportPlaybackProgress({
			ItemId: 'item-1',
			MediaSourceId: 'ms-1',
			PositionTicks: 20_000_000,
			EventName: 'timeupdate'
		});
		await client.reportPlaybackStopped({
			ItemId: 'item-1',
			MediaSourceId: 'ms-1',
			PositionTicks: 30_000_000
		});

		expect(received).toEqual([
			{
				path: '/Sessions/Playing',
				body: expect.objectContaining({ ItemId: 'item-1', PositionTicks: 10_000_000 })
			},
			{
				path: '/Sessions/Playing/Progress',
				body: expect.objectContaining({ PositionTicks: 20_000_000, EventName: 'timeupdate' })
			},
			{
				path: '/Sessions/Playing/Stopped',
				body: expect.objectContaining({ ItemId: 'item-1', PositionTicks: 30_000_000 })
			}
		]);
	});

	it('ne fait jamais fuiter la position dans la trace (query assainie)', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Sessions/Playing/Progress`,
				() => new HttpResponse(null, { status: 204 })
			)
		);

		const { client, traces } = createHarness();
		await client.reportPlaybackProgress({
			ItemId: 'item-1',
			PositionTicks: 3_141_592_653,
			EventName: 'timeupdate'
		});

		expect(traces).toHaveLength(1);
		expect(traces[0]).toMatchObject({
			method: 'POST',
			path: '/Sessions/Playing/Progress',
			status: 204
		});
		const serialized = JSON.stringify(traces);
		expect(serialized).not.toContain('3141592653');
		expect(serialized.toLowerCase()).not.toContain('positionticks');
	});

	it('sanitizeQuery retire les clés de position, quelle que soit la casse', () => {
		expect(
			sanitizeQuery({
				PositionTicks: 123,
				positionTicks: 456,
				startPositionTicks: 789,
				itemId: 'item-1'
			})
		).toEqual({ itemId: 'item-1' });
	});
});
