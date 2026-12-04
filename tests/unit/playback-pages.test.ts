import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import ResumePanel from '#lib/dashboard/playback/ResumePanel.svelte';
import StreamingPanel from '#lib/dashboard/playback/StreamingPanel.svelte';
import TranscodingPanel from '#lib/dashboard/playback/TranscodingPanel.svelte';
import TrickplayPanel from '#lib/dashboard/playback/TrickplayPanel.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'playback-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'playback-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function configuration(overrides: Record<string, unknown> = {}) {
	return {
		MinResumePct: 5,
		MaxResumePct: 90,
		MinAudiobookResume: 5,
		MaxAudiobookResume: 5,
		MinResumeDurationSeconds: 300,
		RemoteClientBitrateLimit: 4_000_000,
		MaxAudioChannels: '8',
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
		},
		...overrides
	};
}

function encodingOptions(overrides: Record<string, unknown> = {}) {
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
		HlsAudioSeekStrategy: 'TrimCopiedAudio',
		SubtitleExtractionTimeoutMinutes: 30,
		...overrides
	};
}

function task(overrides: Record<string, unknown> = {}) {
	return {
		Id: 'trickplay-task',
		Name: 'Generate Trickplay Images',
		State: 'Running',
		CurrentProgressPercentage: 42.4,
		Category: 'Library',
		LastExecutionResult: { Status: 'Completed' },
		...overrides
	};
}

describe('écran reprise — chargement et sauvegarde', () => {
	it('affiche les valeurs serveur et enregistre la configuration complète', async () => {
		const posts: Record<string, unknown>[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				posts.push((await request.json()) as Record<string, unknown>);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(ResumePanel, { props: { client: makeClient() } });
		expect(view.getByRole('status', { name: 'Chargement…' })).toBeInTheDocument();

		const min = await view.findByLabelText('Pourcentage minimal pour reprendre');
		expect(min).toHaveValue(5);
		expect(view.getByLabelText('Pourcentage maximal pour reprendre')).toHaveValue(90);
		expect(view.getByLabelText('Temps de reprise minimal')).toHaveValue(300);

		await fireEvent.input(min, { target: { value: '12' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument());
		expect(posts).toHaveLength(1);
		expect(posts[0]).toMatchObject({
			MinResumePct: 12,
			MaxResumePct: 90,
			MinAudiobookResume: 5,
			MaxAudiobookResume: 5,
			MinResumeDurationSeconds: 300,
			MaxAudioChannels: '8'
		});
	});

	it('refuse une valeur hors bornes sans aucun appel d’écriture', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(ResumePanel, { props: { client: makeClient() } });
		const min = await view.findByLabelText('Pourcentage minimal pour reprendre');

		await fireEvent.input(min, { target: { value: '101' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('La valeur doit être comprise entre 0 et 100.')
		).toBeInTheDocument();
		expect(min.getAttribute('aria-invalid')).toBe('true');
		expect(posts).toBe(0);
	});

	it('affiche une erreur avec reprise quand le chargement échoue', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json(configuration());
			})
		);

		const view = await renderWithProviders(ResumePanel, { props: { client: makeClient() } });
		expect(
			await view.findByText('Échec du chargement des paramètres de la page de résumé')
		).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		await waitFor(() =>
			expect(view.getByLabelText('Pourcentage minimal pour reprendre')).toHaveValue(5)
		);
	});
});

describe('écran streaming — conversion et validation', () => {
	it('affiche la limite en Mb/s et écrit des octets par seconde', async () => {
		const posts: Record<string, unknown>[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration({ RemoteClientBitrateLimit: 4_000_000 }))
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				posts.push((await request.json()) as Record<string, unknown>);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(StreamingPanel, { props: { client: makeClient() } });
		const bitrate = await view.findByLabelText('Limite de débit de streaming Internet (Mbps)');
		expect(bitrate).toHaveValue(4);

		await fireEvent.input(bitrate, { target: { value: '10.25' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument());
		expect(posts[0]).toMatchObject({ RemoteClientBitrateLimit: 10_250_000 });
	});

	it('refuse une limite négative sans écrire', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(StreamingPanel, { props: { client: makeClient() } });
		const bitrate = await view.findByLabelText('Limite de débit de streaming Internet (Mbps)');

		await fireEvent.input(bitrate, { target: { value: '-1' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('La valeur doit être comprise entre 0 et 2147.25.')
		).toBeInTheDocument();
		expect(posts).toBe(0);
	});
});

describe('écran transcodage — options conditionnelles et sauvegarde', () => {
	it('charge la configuration nommée et n’affiche que les champs du mode choisi', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/encoding`, () =>
				HttpResponse.json(encodingOptions())
			)
		);

		const view = await renderWithProviders(TranscodingPanel, { props: { client: makeClient() } });

		const acceleration = await view.findByLabelText('Accélération matérielle');
		expect(acceleration).toHaveValue('none');
		expect(view.getByLabelText('Chemin vers FFmpeg')).toBeDisabled();
		expect(view.getByLabelText('Durée de conservation des segments')).toHaveValue(720);
		expect(view.queryByLabelText('Appareil QSV')).not.toBeInTheDocument();
		expect(view.queryByLabelText('Appareil VA-API')).not.toBeInTheDocument();
		expect(view.queryByText('Activer le décodage matériel pour')).not.toBeInTheDocument();

		await fireEvent.change(acceleration, { target: { value: 'qsv' } });

		expect(await view.findByLabelText('Appareil QSV')).toBeInTheDocument();
		expect(view.getByText('Activer le décodage matériel pour')).toBeInTheDocument();
		expect(view.getByLabelText('H264')).toBeChecked();
		expect(view.getByLabelText('HEVC')).not.toBeChecked();
		expect(view.getByLabelText('HEVC 10bit')).toBeInTheDocument();
		expect(view.getByText('Options d’encodage matériel')).toBeInTheDocument();
	});

	it('enregistre les codecs cochés et les valeurs modifiées dans « encoding »', async () => {
		const posts: Record<string, unknown>[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/encoding`, () =>
				HttpResponse.json(encodingOptions())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/encoding`, async ({ request }) => {
				posts.push((await request.json()) as Record<string, unknown>);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(TranscodingPanel, { props: { client: makeClient() } });

		await fireEvent.change(await view.findByLabelText('Accélération matérielle'), {
			target: { value: 'nvenc' }
		});
		await fireEvent.click(await view.findByLabelText('HEVC'));
		await fireEvent.input(view.getByLabelText('CRF d’encodage H.264'), {
			target: { value: '20' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument());
		expect(posts).toHaveLength(1);
		expect(posts[0]).toMatchObject({
			HardwareAccelerationType: 'nvenc',
			HardwareDecodingCodecs: ['h264', 'hevc'],
			H264Crf: 20,
			H265Crf: 28,
			SubtitleExtractionTimeoutMinutes: 30
		});
	});

	it('refuse un CRF hors bornes sans écrire', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration/encoding`, () =>
				HttpResponse.json(encodingOptions())
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/encoding`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(TranscodingPanel, { props: { client: makeClient() } });
		const crf = await view.findByLabelText('CRF d’encodage H.265');

		await fireEvent.input(crf, { target: { value: '52' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('La valeur doit être comprise entre 0 et 51.')
		).toBeInTheDocument();
		expect(posts).toBe(0);
	});
});

describe('écran trickplay — sauvegarde et état de la tâche', () => {
	it('affiche la planification et la progression de la génération', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () =>
				HttpResponse.json([task()])
			)
		);

		const view = await renderWithProviders(TrickplayPanel, { props: { client: makeClient() } });

		expect(await view.findByLabelText('Intervalle d’image')).toHaveValue(10000);
		expect(await view.findByText('En cours')).toBeInTheDocument();
		expect(view.getByText('42 %')).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Voir les tâches planifiées' })).toHaveAttribute(
			'href',
			'#/dashboard/tasks'
		);
	});

	it('enregistre les options imbriquées et la liste des largeurs', async () => {
		const posts: Record<string, unknown>[] = [];
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json([task()])),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, async ({ request }) => {
				posts.push((await request.json()) as Record<string, unknown>);
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(TrickplayPanel, { props: { client: makeClient() } });
		const widths = await view.findByLabelText('Largeur des résolutions');

		await fireEvent.input(widths, { target: { value: '320, 640' } });
		await fireEvent.input(view.getByLabelText('Intervalle d’image'), {
			target: { value: '5000' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument());
		expect(posts[0]).toMatchObject({
			TrickplayOptions: {
				Interval: 5000,
				WidthResolutions: [320, 640],
				TileWidth: 10,
				TileHeight: 10,
				JpegQuality: 90,
				Qscale: 4,
				ProcessThreads: 1
			},
			MinResumePct: 5
		});
	});

	it('refuse une liste de largeurs invalide sans écrire', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Configuration`, () =>
				HttpResponse.json(configuration())
			),
			http.get(`${JELLYFIN_ORIGIN}/ScheduledTasks`, () => HttpResponse.json([task()])),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderWithProviders(TrickplayPanel, { props: { client: makeClient() } });
		const widths = await view.findByLabelText('Largeur des résolutions');

		await fireEvent.input(widths, { target: { value: '320,abc' } });
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		expect(
			await view.findByText('Saisissez une liste de largeurs positives séparées par des virgules.')
		).toBeInTheDocument();
		expect(posts).toBe(0);
	});
});
