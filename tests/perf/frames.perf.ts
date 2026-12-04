import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MATRIX_ID, mockDetailsRoutes } from '../e2e/details';
import { signInWithFixture } from '../e2e/session';
import { DIRECT_ITEM_ID, mockVideoRoutes } from '../e2e/video';
import { loadBudgets } from './lib';

const REPORT = join(process.cwd(), 'perf/report');
const FRAME_BUDGET_MS = 40;
const SAMPLE_MS = 4_000;

const SOURCE_4K = {
	Id: 'ms-4k',
	Protocol: 'File',
	Type: 'Default',
	Container: 'mp4',
	ETag: 'etag-4k',
	IsRemote: false,
	SupportsDirectPlay: true,
	SupportsDirectStream: true,
	SupportsTranscoding: true,
	RequiredHttpHeaders: {},
	DefaultAudioStreamIndex: 1,
	DefaultSubtitleStreamIndex: null,
	RunTimeTicks: 40_000_000,
	MediaStreams: [
		{
			Codec: 'h264',
			Type: 'Video',
			Index: 0,
			IsDefault: true,
			Width: 3840,
			Height: 2160,
			Bitrate: 12_000_000,
			VideoRange: 'SDR'
		},
		{
			Codec: 'aac',
			Type: 'Audio',
			Index: 1,
			Language: 'eng',
			Channels: 2,
			IsDefault: true,
			DisplayTitle: 'English - AAC - Stereo'
		}
	]
};

test.use({
	serviceWorkers: 'block',
	launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }
});

test.beforeAll(() => {
	mkdirSync(REPORT, { recursive: true });
});

test.beforeEach(async ({ page }) => {
	await mockDetailsRoutes(page);
	await signInWithFixture(page);
	await mockVideoRoutes(page);

	// Après `mockVideoRoutes` : ces handlers gagnent et remplacent la source
	// directe 320×180 par un H.264 3840×2160 (fixture `4k-uhd.mp4`, 4 s).
	await page.route(
		(url) => url.pathname === `/Items/${MATRIX_ID}/PlaybackInfo`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ MediaSources: [SOURCE_4K], PlaySessionId: 'ps-4k' })
			})
	);
	await page.route(
		(url) => /\/Videos\/[^/]+\/stream\.mp4$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'video/mp4',
				body: readFileSync('tests/fixtures/media/4k-uhd.mp4')
			})
	);
	await page.addInitScript(() => {
		localStorage.setItem('enableautobitratebitrate-Video-true', 'false');
		localStorage.setItem('maxbitrate-Video-true', '140000000');
	});
});

test('lecture 4K — fluidité des frames (rAF)', async ({ page }) => {
	const budgets = loadBudgets();

	await page.setViewportSize({ width: 1920, height: 1080 });
	await page.goto(`/web/#/video?id=${DIRECT_ITEM_ID}`);

	const video = page.getByTestId('direct-media');
	await expect(video).toBeVisible();
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).videoWidth), {
			timeout: 30_000
		})
		.toBe(3840);
	await expect
		.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime), {
			timeout: 30_000
		})
		.toBeGreaterThan(0.3);

	const stats = await page.evaluate(async (sampleMs) => {
		const deltas: number[] = [];
		await new Promise<void>((resolve) => {
			let last = performance.now();
			const deadline = last + sampleMs;
			const tick = (now: number) => {
				deltas.push(now - last);
				last = now;
				if (now >= deadline) resolve();
				else requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		const sorted = [...deltas].sort((left, right) => left - right);
		const ratio = deltas.filter((delta) => delta < 40).length / deltas.length;
		return {
			frames: deltas.length,
			ratio,
			median: sorted[Math.floor(sorted.length / 2)] ?? 0,
			p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
			max: sorted.at(-1) ?? 0
		};
	}, SAMPLE_MS);

	const played = await video.evaluate((element) => {
		const media = element as HTMLVideoElement;
		return { currentTime: media.currentTime, dropped: media.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0 };
	});

	console.log(
		`[perf] 4K: ${stats.frames} frames, ${(stats.ratio * 100).toFixed(1)} % < ${FRAME_BUDGET_MS} ms ` +
			`(médiane ${stats.median.toFixed(1)} ms, p95 ${stats.p95.toFixed(1)} ms, max ${stats.max.toFixed(1)} ms, ` +
			`currentTime ${played.currentTime.toFixed(1)} s, frames perdues ${played.dropped})`
	);
	writeFileSync(join(REPORT, 'frames-4k.json'), JSON.stringify({ ...stats, ...played }, null, 2));

	// La lecture doit réellement avoir progressé pendant l'échantillon.
	expect(played.currentTime).toBeGreaterThan(1);
	expect(stats.frames).toBeGreaterThan(30);
	expect(stats.ratio, `part des frames sous ${FRAME_BUDGET_MS} ms`).toBeGreaterThanOrEqual(
		budgets.frames4k.ratioUnder40ms.budget
	);
});
