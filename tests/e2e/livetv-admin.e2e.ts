import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import { signInWithFixture } from './session';

const SCREENSHOTS = join('qa', 'visual', 'livetv-admin');

interface MockTuner {
	Id: string;
	Type: string;
	Url: string;
	FriendlyName: string;
	TunerCount?: number;
	FallbackMaxStreamingBitrate?: number;
	AllowStreamSharing?: boolean;
	IgnoreDts?: boolean;
	ReadAtNativeFramerate?: boolean;
}

interface MockProvider {
	Id: string;
	Type: string;
	Path?: string;
	ListingsId?: string;
	Username?: string;
	Password?: string;
}

interface LiveTvConfig {
	TunerHosts: MockTuner[];
	ListingProviders: MockProvider[];
	GuideDays?: number;
	RecordingPath?: string;
	MovieRecordingPath?: string;
	SeriesRecordingPath?: string;
	PrePaddingSeconds?: number;
	PostPaddingSeconds?: number;
	RecordingPostProcessor?: string;
	RecordingPostProcessorArguments?: string;
	SaveRecordingNFO?: boolean;
	SaveRecordingImages?: boolean;
	EnableRecordingSubfolders?: boolean;
}

interface LiveTvMock {
	readonly state: {
		config: LiveTvConfig;
		tasks: Array<Record<string, unknown>>;
	};
	readonly posts: unknown[];
	readonly starts: string[];
	readonly deletes: string[];
}

const TYPES = [
	{ Name: 'M3U', Id: 'm3u' },
	{ Name: 'HDHomeRun', Id: 'hdhomerun' }
];

function config(overrides: Partial<LiveTvConfig> = {}): LiveTvConfig {
	return {
		TunerHosts: [
			{
				Id: 'tuner-1',
				Type: 'm3u',
				Url: 'http://example.test/list.m3u',
				FriendlyName: 'Salon',
				TunerCount: 2,
				FallbackMaxStreamingBitrate: 30_000_000,
				AllowStreamSharing: true,
				IgnoreDts: true,
				ReadAtNativeFramerate: true
			}
		],
		ListingProviders: [{ Id: 'provider-1', Type: 'xmltv', Path: '/media/guide.xml' }],
		GuideDays: 5,
		RecordingPath: '/media/tv',
		MovieRecordingPath: '/media/films',
		SeriesRecordingPath: '/media/series',
		PrePaddingSeconds: 120,
		PostPaddingSeconds: 300,
		RecordingPostProcessor: '/usr/bin/post',
		RecordingPostProcessorArguments: '--fast',
		SaveRecordingNFO: true,
		SaveRecordingImages: false,
		EnableRecordingSubfolders: true,
		...overrides
	};
}

async function mockLiveTv(
	page: Page,
	options: { empty?: boolean; running?: boolean } = {}
): Promise<LiveTvMock> {
	const state: LiveTvMock['state'] = {
		config: {
			...config(),
			...(options.empty ? { TunerHosts: [], ListingProviders: [] } : {})
		},
		tasks: [
			{ Id: 'task-scan', Key: 'ScanMediaLibrary', State: 'Idle' },
			{
				Id: 'task-guide',
				Key: 'RefreshGuide',
				State: options.running ? 'Running' : 'Idle',
				CurrentProgressPercentage: options.running ? 45 : 0
			}
		]
	};
	const posts: unknown[] = [];
	const starts: string[] = [];
	const deletes: string[] = [];

	await page.route('**/System/Configuration/livetv', async (route) => {
		if (route.request().method() === 'POST') {
			const body = (await route.request().postDataJSON()) as LiveTvConfig;
			posts.push(body);
			state.config = body;
			return route.fulfill({ status: 204, body: '' });
		}

		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(state.config)
		});
	});

	await page.route(/\/ScheduledTasks(\?.*)?$/, (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(state.tasks)
		})
	);

	await page.route(/\/ScheduledTasks\/Running\/[^/]+$/, (route) => {
		const taskId = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
		starts.push(taskId);
		state.tasks = state.tasks.map((task) =>
			task.Id === taskId
				? { ...task, State: 'Running', CurrentProgressPercentage: 10 }
				: task
		);
		return route.fulfill({ status: 204, body: '' });
	});

	await page.route('**/LiveTv/TunerHosts/Types', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(TYPES)
		})
	);

	await page.route(/\/LiveTv\/TunerHosts(\?.*)?$/, async (route) => {
		if (route.request().method() === 'DELETE') {
			const id = new URL(route.request().url()).searchParams.get('id') ?? '';
			deletes.push(id);
			state.config = {
				...state.config,
				TunerHosts: state.config.TunerHosts.filter((tuner) => tuner.Id !== id)
			};
			return route.fulfill({ status: 204, body: '' });
		}

		const body = (await route.request().postDataJSON()) as MockTuner;
		posts.push(body);
		state.config = {
			...state.config,
			TunerHosts: [
				...state.config.TunerHosts.filter((tuner) => tuner.Id !== body.Id),
				{ ...body, Id: body.Id ?? 'tuner-new' }
			]
		};
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(body)
		});
	});

	await page.route('**/LiveTv/Tuners/Discover**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{
					Type: 'hdhomerun',
					Url: 'http://10.0.0.42',
					DeviceId: 'hdhr-42',
					FriendlyName: 'HDHomeRun du salon'
				}
			])
		})
	);

	await page.route('**/LiveTv/ListingProviders/Default', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Type: 'xmltv',
				Path: '',
				MovieCategories: [],
				KidsCategories: [],
				NewsCategories: [],
				SportsCategories: [],
				EnableAllTuners: true,
				EnabledTuners: []
			})
		})
	);

	await page.route('**/LiveTv/ListingProviders/SchedulesDirect/Countries', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Europe: [{ fullName: 'Belgique', shortName: 'BE' }],
				ZZZ: [{ fullName: 'Inconnu', shortName: 'ZZ' }]
			})
		})
	);

	await page.route('**/LiveTv/ListingProviders/Lineups**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ Id: 'lineup-1', Name: 'Proximus TV' }])
		})
	);

	await page.route(/\/LiveTv\/ListingProviders(\?.*)?$/, async (route) => {
		if (route.request().method() === 'DELETE') {
			const id = new URL(route.request().url()).searchParams.get('id') ?? '';
			deletes.push(id);
			state.config = {
				...state.config,
				ListingProviders: state.config.ListingProviders.filter(
					(provider) => provider.Id !== id
				)
			};
			return route.fulfill({ status: 204, body: '' });
		}

		const body = (await route.request().postDataJSON()) as MockProvider;
		posts.push(body);
		const withId = { ...body, Id: body.Id ?? 'provider-new' };
		state.config = {
			...state.config,
			ListingProviders: [
				...state.config.ListingProviders.filter((provider) => provider.Id !== withId.Id),
				withId
			]
		};
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(withId)
		});
	});

	await page.route('**/LiveTv/ChannelMappingOptions**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				ProviderName: 'XMLTV',
				TunerChannels: [
					{ Id: 'tuner-ch-1', Name: 'La Une' },
					{ Id: 'tuner-ch-2', Name: 'La Deux', ProviderChannelId: 'provider-ch-2' }
				],
				ProviderChannels: [
					{ Id: 'provider-ch-1', Name: 'La Une HD' },
					{ Id: 'provider-ch-2', Name: 'La Deux HD' }
				]
			})
		})
	);

	await page.route('**/LiveTv/ChannelMappings', async (route) => {
		const body = (await route.request().postDataJSON()) as {
			TunerChannelId: string;
			ProviderChannelId: string;
		};
		posts.push(body);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				Id: body.TunerChannelId,
				Name: 'La Une',
				ProviderChannelId: body.ProviderChannelId,
				ProviderChannelName: 'La Une HD'
			})
		});
	});

	return { state, posts, starts, deletes };
}

test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
	mkdirSync(SCREENSHOTS, { recursive: true });
});

test.describe('administration TV en direct', () => {
	test('liste les tuners, mappe une chaîne et rafraîchit le guide', async ({ page }) => {
		const mock = await mockLiveTv(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/livetv');

		await expect(
			page.getByRole('heading', { level: 1, name: 'TV en direct' })
		).toBeVisible();
		await expect(page.getByRole('heading', { level: 3, name: 'Salon' })).toBeVisible();
		await expect(page.getByText('http://example.test/list.m3u')).toBeVisible();
		await expect(page.getByRole('link', { name: 'XMLTV /media/guide.xml' })).toBeVisible();

		await page.getByRole('button', { name: 'Mapper les chaînes de XMLTV' }).click();
		const dialog = page.getByRole('dialog', { name: 'Carte des chaînes' });
		await expect(dialog).toBeVisible();
		await dialog
			.getByRole('combobox', { name: 'Chaîne du guide — La Une' })
			.selectOption('provider-ch-1');
		await expect.poll(() => mock.posts.length).toBeGreaterThanOrEqual(1);
		expect(mock.posts.at(-1)).toEqual({
			ProviderId: 'provider-1',
			TunerChannelId: 'tuner-ch-1',
			ProviderChannelId: 'provider-ch-1'
		});
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);

		await page.getByRole('button', { name: 'Actualiser les données du guide' }).click();
		await expect.poll(() => mock.starts).toEqual(['task-guide']);
		await expect(page.getByRole('progressbar')).toBeVisible();

		await page.getByRole('button', { name: 'Supprimer le tuner Salon' }).click();
		const confirm = page.getByRole('dialog', { name: "Supprimer l'appareil" });
		await confirm.getByRole('button', { name: 'Supprimer' }).click();
		await expect(page.getByText('Aucun tuner configuré')).toBeVisible();
		expect(mock.deletes).toEqual(['tuner-1']);
	});

	test('affiche un état vide explicite sans tuner', async ({ page }) => {
		await mockLiveTv(page, { empty: true });
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/livetv');

		await expect(page.getByText('Aucun tuner configuré')).toBeVisible();
		await expect(
			page.getByText(
				'Ajoutez un tuner pour recevoir des chaînes et les données du guide des programmes.'
			)
		).toBeVisible();
		await expect(page.getByText('Aucun fournisseur de guide configuré')).toBeVisible();
		await expect(page.getByRole('link', { name: 'Ajouter un tuner' })).toBeVisible();
	});

	test('ajoute un fournisseur XMLTV depuis l’état du serveur', async ({ page }) => {
		const mock = await mockLiveTv(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/livetv');

		await page.getByText('Ajouter un fournisseur').click();
		await page.getByRole('link', { name: 'XMLTV', exact: true }).click();

		await expect(page).toHaveURL(/#\/dashboard\/livetv\/guide\?type=xmltv$/);
		await expect(page.getByLabel('Fichier ou URL')).toHaveValue('');
		await page.getByLabel('Fichier ou URL').fill('/media/new-guide.xml');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page).toHaveURL(/#\/dashboard\/livetv$/);
		expect(mock.posts.at(-1)).toMatchObject({
			Type: 'xmltv',
			Path: '/media/new-guide.xml',
			EnableAllTuners: true
		});
	});

	test('édite un tuner et enregistre avec son identifiant', async ({ page }) => {
		const mock = await mockLiveTv(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/livetv/tuner?id=tuner-1');

		const type = page.getByLabel('Type de tuner');
		await expect(type).toHaveValue('m3u');
		await expect(type).toBeDisabled();
		await expect(page.getByLabel("Nom d'affichage")).toHaveValue('Salon');
		await expect(page.getByRole('button', { name: 'Détecter mes appareils' })).toHaveCount(0);

		await page.getByLabel("Nom d'affichage").fill('Salon principal');
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page).toHaveURL(/#\/dashboard\/livetv$/);
		expect(mock.posts.at(-1)).toMatchObject({
			Id: 'tuner-1',
			Type: 'm3u',
			FriendlyName: 'Salon principal'
		});
	});

	test('enregistre les réglages DVR avec les marges converties', async ({ page }) => {
		const mock = await mockLiveTv(page);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/web/#/dashboard/livetv/recordings');

		await expect(
			page.getByLabel("Chemin d'enregistrement par défaut")
		).toHaveValue('/media/tv');
		await page
			.getByLabel('Nombre de jours du guide des programmes à télécharger')
			.selectOption('7');
		await page.getByLabel('Commencer si possible').fill('1.5');
		await page.getByLabel('Arrêter si possible').fill('3');
		await page
			.getByLabel('Enregistrer les images des métadonnées du fournisseur')
			.check();
		await page.getByRole('button', { name: 'Sauvegarder' }).click();

		await expect(page.getByText('Paramètres enregistrés.')).toBeVisible();
		expect(mock.posts.at(-1)).toMatchObject({
			GuideDays: 7,
			PrePaddingSeconds: 90,
			PostPaddingSeconds: 180,
			SaveRecordingImages: true
		});
	});

	test('le DOM des quatre écrans passe html-validate, sans erreur console ni débordement', async ({
		page
	}) => {
		const consoleErrors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') consoleErrors.push(message.text());
		});

		const routes: Array<{
			path: string;
			text?: string;
			selector?: string;
			sheet: RegExp;
		}> = [
			{
				path: '#/dashboard/livetv',
				text: '/media/guide.xml',
				sheet: /LiveTvPage/
			},
			{
				path: '#/dashboard/livetv/tuner?id=tuner-1',
				selector: '#tuner-url',
				sheet: /TunerPage/
			},
			{
				path: '#/dashboard/livetv/guide?type=xmltv',
				selector: '#guide-path',
				sheet: /GuidePage/
			},
			{
				path: '#/dashboard/livetv/recordings',
				selector: '#dvr-recording-path',
				sheet: /RecordingsPage/
			}
		];

		for (const route of routes) {
			for (const width of [390, 1440]) {
				await mockLiveTv(page);
				await page.setViewportSize({ width, height: 844 });
				await page.goto(`/web/?validation=${width}${route.path}`);
				if (route.text) {
					await expect(page.getByText(route.text).first()).toBeVisible();
				} else if (route.selector) {
					await expect(page.locator(route.selector).first()).toBeVisible();
				}

				await page.waitForFunction((source) => {
					const matcher = new RegExp(source);
					return [...document.styleSheets].some(
						(sheet) =>
							sheet.href &&
							matcher.test(sheet.href) &&
							(() => {
								try {
									return sheet.cssRules.length > 0;
								} catch {
									return true;
								}
							})()
					);
				}, route.sheet.source);

				const overflow = await page.evaluate(
					() => document.documentElement.scrollWidth - document.documentElement.clientWidth
				);
				expect(overflow, `débordement à ${width}px sur ${route.path}`).toBe(0);

				const report = await createHtmlValidator({ frameworkShell: true }).validateString(
					await page.content()
				);
				expect(messagesOf(report), `html-validate sur ${route.path} à ${width}px`).toEqual([]);
			}
		}

		expect(consoleErrors).toEqual([]);
	});

	test('captures de la porte visuelle', async ({ page }) => {
		for (const viewport of [
			{ name: '390x844', width: 390, height: 844 },
			{ name: '1440x900', width: 1440, height: 900 }
		]) {
			await mockLiveTv(page, { empty: true });
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await page.goto(`/web/?capture=sans-tuner-${viewport.name}#/dashboard/livetv`);
			await expect(page.getByText('Aucun tuner configuré')).toBeVisible();
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `sans-tuner-${viewport.name}.png`),
				fullPage: true
			});

			await mockLiveTv(page);
			await page.goto(`/web/?capture=liste-tuner-${viewport.name}#/dashboard/livetv`);
			await expect(page.getByRole('link', { name: 'XMLTV /media/guide.xml' })).toBeVisible();
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `liste-tuner-${viewport.name}.png`),
				fullPage: true
			});

			await mockLiveTv(page);
			await page.goto(
				`/web/?capture=edition-tuner-${viewport.name}#/dashboard/livetv/tuner?id=tuner-1`
			);
			await expect(page.getByLabel('Type de tuner')).toHaveValue('m3u');
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `edition-tuner-${viewport.name}.png`),
				fullPage: true
			});

			await mockLiveTv(page);
			await page.goto(
				`/web/?capture=enregistrements-${viewport.name}#/dashboard/livetv/recordings`
			);
			await expect(page.getByLabel("Chemin d'enregistrement par défaut")).toHaveValue(
				'/media/tv'
			);
			await page.evaluate(() => window.scrollTo(0, 0));
			await page.screenshot({
				path: join(SCREENSHOTS, `enregistrements-${viewport.name}.png`),
				fullPage: true
			});
		}
	});
});
