import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'playback-settings');

interface PlaybackMock {
	readonly configurationPosts: Record<string, unknown>[];
	readonly encodingPosts: Record<string, unknown>[];
}

function baseConfiguration(): Record<string, unknown> {
	return {
		MinResumePct: 5,
		MaxResumePct: 90,
		MinAudiobookResume: 5,
		MaxAudiobookResume: 5,
		MinResumeDurationSeconds: 300,
		RemoteClientBitrateLimit: 4_000_000,
		ServerName: 'guinness',
		TrickplayOptions: {
			EnableHwAcceleration: false,
			EnableHwEncoding: false,
			EnableKeyFrameOnlyExtraction: false,
			ScanBehavior: 'NonBlocking',
			ProcessPriority: 'BelowNormal',
			Interval: 10_000,
			WidthResolutions: [320],
			TileWidth: 10,
			TileHeight: 10,
			Qscale: 4,
			JpegQuality: 90,
			ProcessThreads: 1
		}
	};
}

function baseEncoding(): Record<string, unknown> {
	return {
		HardwareAccelerationType: 'none',
		EncoderAppPathDisplay: '/usr/lib/jellyfin-ffmpeg/ffmpeg',
		TranscodingTempPath: '/config/transcodes',
		FallbackFontPath: '/usr/share/fonts',
		EnableFallbackFont: false,
		EnableAudioVbr: true,
		DownMixAudioBoost: 2,
		DownMixStereoAlgorithm: 'None',
		MaxMuxingQueueSize: 2048,
		EnableThrottling: true,
		ThrottleDelaySeconds: 180,
		EnableSegmentDeletion: true,
		SegmentKeepSeconds: 720,
		HardwareDecodingCodecs: ['h264'],
		EnableDecodingColorDepth10Hevc: false,
		EnableDecodingColorDepth10Vp9: false,
		EnableDecodingColorDepth10HevcRext: false,
		EnableDecodingColorDepth12HevcRext: false,
		EnableEnhancedNvdecDecoder: false,
		PreferSystemNativeHwDecoder: false,
		EnableHardwareEncoding: false,
		EnableIntelLowPowerH264HwEncoder: false,
		EnableIntelLowPowerHevcHwEncoder: false,
		AllowHevcEncoding: false,
		AllowAv1Encoding: false,
		EnableTonemapping: false,
		TonemappingAlgorithm: 'none',
		TonemappingMode: 'auto',
		TonemappingRange: 'auto',
		TonemappingDesat: 0,
		TonemappingPeak: 100,
		EnableVppTonemapping: false,
		VppTonemappingBrightness: 16,
		VppTonemappingContrast: 1,
		EnableVideoToolboxTonemapping: false,
		EncodingThreadCount: -1,
		EncoderPreset: 'auto',
		H265Crf: 28,
		H264Crf: 23,
		DeinterlaceMethod: 'yadif',
		DeinterlaceDoubleRate: false,
		EnableSubtitleExtraction: true,
		HlsAudioSeekStrategy: 'TrimCopiedAudio'
	};
}

async function mockPlayback(
	page: Page,
	overrides: { configuration?: Record<string, unknown>; encoding?: Record<string, unknown> } = {}
): Promise<PlaybackMock> {
	let configuration = { ...baseConfiguration(), ...overrides.configuration };
	let encoding = { ...baseEncoding(), ...overrides.encoding };
	const configurationPosts: Record<string, unknown>[] = [];
	const encodingPosts: Record<string, unknown>[] = [];

	await page.route('**/System/Configuration/encoding', async (route) => {
		const request = route.request();
		if (request.method() === 'POST') {
			const body = (await request.postDataJSON()) as Record<string, unknown>;
			encodingPosts.push(body);
			encoding = body;
			return route.fulfill({ status: 204, body: '' });
		}
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(encoding)
		});
	});

	await page.route('**/System/Configuration', async (route) => {
		const request = route.request();
		if (request.method() === 'POST') {
			const body = (await request.postDataJSON()) as Record<string, unknown>;
			configurationPosts.push(body);
			configuration = body;
			return route.fulfill({ status: 204, body: '' });
		}
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(configuration)
		});
	});

	await page.route('**/ScheduledTasks**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{
					Id: 'trickplay-task',
					Name: 'Generate Trickplay Images',
					State: 'Running',
					CurrentProgressPercentage: 42.4,
					Category: 'Library',
					LastExecutionResult: { Status: 'Completed' }
				}
			])
		})
	);

	return { configurationPosts, encodingPosts };
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('réglages de lecture', () => {
	test('reprise : valeurs serveur, validation et sauvegarde', async ({ page }) => {
		const mock = await mockPlayback(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/playback/resume');

		const min = page.getByLabel('Pourcentage minimal pour reprendre');
		await expect(min).toHaveValue('5');
		await expect(page.getByLabel('Temps de reprise minimal', { exact: true })).toHaveValue('300');

		await min.fill('101');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();
		await expect(page.getByText('La valeur doit être comprise entre 0 et 100.')).toBeVisible();
		expect(mock.configurationPosts).toHaveLength(0);

		await min.fill('12');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.configurationPosts.length).toBe(1);
		expect(mock.configurationPosts[0]).toMatchObject({
			MinResumePct: 12,
			MaxResumePct: 90,
			MinResumeDurationSeconds: 300,
			ServerName: 'guinness'
		});
	});

	test('streaming : limite convertie en octets par seconde', async ({ page }) => {
		const mock = await mockPlayback(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/playback/streaming');

		const bitrate = page.getByLabel('Limite de débit de streaming Internet (Mbps)');
		await expect(bitrate).toHaveValue('4');
		await bitrate.fill('10.25');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.configurationPosts.length).toBe(1);
		expect(mock.configurationPosts[0]).toMatchObject({ RemoteClientBitrateLimit: 10_250_000 });
	});

	test('transcodage : champs conditionnels et configuration nommée', async ({ page }) => {
		const mock = await mockPlayback(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/playback/transcoding');

		const acceleration = page.getByLabel('Accélération matérielle');
		await expect(acceleration).toHaveValue('none');
		await expect(page.getByLabel('Chemin vers FFmpeg')).toBeDisabled();

		await acceleration.selectOption('qsv');
		await expect(page.getByLabel('Appareil QSV')).toBeVisible();
		await expect(page.getByText('Activer le décodage matériel pour')).toBeVisible();
		await page.getByLabel('Durée de conservation des segments').fill('900');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.encodingPosts.length).toBe(1);
		expect(mock.encodingPosts[0]).toMatchObject({
			HardwareAccelerationType: 'qsv',
			SegmentKeepSeconds: 900,
			EncodingThreadCount: -1
		});

		// La lecture suivante de la configuration « encoding » voit la valeur écrite :
		// c'est ce que le serveur appliquera au prochain transcodage.
		await page.reload();
		await expect(page.getByLabel('Durée de conservation des segments')).toHaveValue('900');
		await expect(page.getByLabel('Accélération matérielle')).toHaveValue('qsv');
	});

	test('trickplay : options et état de la génération planifiée', async ({ page }) => {
		const mock = await mockPlayback(page);

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/playback/trickplay');

		await expect(page.getByLabel("Intervalle d'image")).toHaveValue('10000');
		await expect(page.getByRole('cell', { name: 'En cours' })).toBeVisible();
		await expect(page.getByRole('cell', { name: '42 %' })).toBeVisible();

		await page.getByLabel('Largeur des résolutions').fill('320, 640');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		await expect.poll(() => mock.configurationPosts.length).toBe(1);
		expect(mock.configurationPosts[0]).toMatchObject({
			TrickplayOptions: { Interval: 10_000, WidthResolutions: [320, 640], JpegQuality: 90 }
		});
	});

	test('DOM valide, sans erreur console ni débordement sur les quatre pages', async ({ page }) => {
		await mockPlayback(page);
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});
		page.on('pageerror', (error) => consoleErrors.push(error.message));

		const routes = ['resume', 'streaming', 'transcoding', 'trickplay'];

		for (const width of [390, 1440]) {
			for (const route of routes) {
				await page.setViewportSize({ width, height: 844 });
				await page.goto(`/web/?validation=${width}-${route}#/dashboard/playback/${route}`);
				await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();

				const overflow = await page.evaluate(
					() => document.documentElement.scrollWidth - document.documentElement.clientWidth
				);
				expect(overflow, `débordement ${route} à ${width}px`).toBe(0);

				const report = await createHtmlValidator({ frameworkShell: true }).validateString(
					await page.content()
				);
				expect(messagesOf(report), `html-validate ${route} à ${width}px`).toEqual([]);
			}
		}

		expect(consoleErrors).toEqual([]);
	});

	test('aucun chevauchement des contrôles, tableau trickplay aligné', async ({ page }) => {
		await mockPlayback(page);

		for (const width of [390, 1440]) {
			for (const route of ['resume', 'streaming', 'transcoding', 'trickplay']) {
				await page.setViewportSize({ width, height: 844 });
				await page.goto(`/web/?overlap=${width}-${route}#/dashboard/playback/${route}`);
				await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();

				const overlaps = await page.evaluate(() => {
					const interactive = [
						...document.querySelectorAll<HTMLElement>(
							'.pb-form input, .pb-form select, .pb-form button, .pb-form a'
						)
					].filter((element) => element.offsetParent !== null);
					const boxes = interactive.map((element) => element.getBoundingClientRect());
					const collisions: string[] = [];

					for (let index = 0; index < boxes.length; index += 1) {
						for (let other = index + 1; other < boxes.length; other += 1) {
							const a = boxes[index]!;
							const b = boxes[other]!;
							const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
							const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
							if (overlapX > 1 && overlapY > 1) collisions.push(`${index}/${other}`);
						}
					}

					return collisions;
				});

				expect(overlaps, `chevauchement ${route} à ${width}px`).toEqual([]);
			}

			await page.goto(`/web/?overlap=table-${width}#/dashboard/playback/trickplay`);
			await expect(page.getByLabel("Intervalle d'image")).toBeVisible();

			const rows = await page.locator('.pb-table tr').evaluateAll((nodes) =>
				nodes.map((row) => {
					const head = row.querySelector('th')!.getBoundingClientRect();
					const value = row.querySelector('td')!.getBoundingClientRect();
					return {
						headLeft: head.left,
						valueLeft: value.left,
						headTop: head.top,
						valueTop: value.top
					};
				})
			);

			const widths = await page.evaluate(() => ({
				table: document.querySelector('.pb-table')!.getBoundingClientRect().width,
				form: document.querySelector('.pb-form')!.getBoundingClientRect().width
			}));
			expect(
				Math.abs(widths.table - widths.form),
				`largeur du tableau à ${width}px`
			).toBeLessThanOrEqual(1);

			expect(rows.length).toBeGreaterThan(0);
			for (const row of rows) {
				expect(Math.abs(row.valueLeft - rows[0]!.valueLeft)).toBeLessThanOrEqual(2);
				expect(Math.abs(row.headLeft - rows[0]!.headLeft)).toBeLessThanOrEqual(2);
				expect(Math.abs(row.headTop - row.valueTop)).toBeLessThanOrEqual(2);
			}
		}
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			for (const route of ['resume', 'streaming', 'transcoding', 'trickplay']) {
				await mockPlayback(page);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.goto(`/web/?capture=${route}-${viewport.name}#/dashboard/playback/${route}`);
				await expect(page.getByRole('button', { name: 'Sauvegarder' })).toBeVisible();
				await page.evaluate(() => window.scrollTo(0, 0));
				await page.screenshot({
					path: join(SCREENSHOTS, `${route}-${viewport.name}.png`),
					fullPage: true
				});
			}

			const mock = await mockPlayback(page);
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=enregistre-${viewport.name}#/dashboard/playback/resume`);
			const min = page.getByLabel('Pourcentage minimal pour reprendre');
			await expect(min).toHaveValue('5');
			await min.fill('12');
			await page.getByRole('button', { name: 'Sauvegarder' }).click();
			await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
			await expect.poll(() => mock.configurationPosts.length).toBe(1);
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `enregistre-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});
