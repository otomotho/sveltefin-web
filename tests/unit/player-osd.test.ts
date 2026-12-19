import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import PlayerOsd from '../../src/lib/playback/PlayerOsd.svelte';
import { PlayerOsdController, PSEUDO_FULLSCREEN_CLASS } from '../../src/lib/playback/osd.svelte.js';
import {
	OSD_HIDE_DELAY_MS,
	chapterMarkers,
	formatPlaybackTime,
	pickTrickplayInfo,
	sliderToVolume,
	trickplayTile,
	trickplayUrl,
	volumeToSlider
} from '../../src/lib/playback/osd.js';
import type { AudioTrackInfo, SubtitleTrackInfo } from '../../src/lib/playback/tracks.js';
import {
	createInputService,
	setInputService,
	type InputService
} from '../../src/lib/input/index.js';
import { prefs } from '../../src/lib/prefs/index.js';
import { renderWithProviders } from '../helpers/render';

interface SchedulerEntry {
	readonly callback: () => void;
	readonly delay: number;
}

function manualScheduler() {
	let entries: Array<SchedulerEntry | null> = [];
	const delays: number[] = [];

	return {
		delays,
		get pending(): number {
			return entries.filter(Boolean).length;
		},
		set(callback: () => void, delay: number): SchedulerEntry {
			const entry = { callback, delay };
			entries.push(entry);
			delays.push(delay);
			return entry;
		},
		clear(handle: unknown): void {
			entries = entries.map((entry) => (entry === handle ? null : entry));
		},
		fire(): void {
			const ready = entries.filter((entry): entry is SchedulerEntry => entry !== null);
			entries = [];
			for (const entry of ready) entry.callback();
		}
	};
}

type Scheduler = ReturnType<typeof manualScheduler>;

function makeMedia(): HTMLMediaElement {
	const media = document.createElement('video');
	let paused = true;
	let currentTime = 0;

	Object.defineProperties(media, {
		currentTime: {
			configurable: true,
			get: () => currentTime,
			set: (value: number) => {
				currentTime = value;
			}
		},
		duration: { configurable: true, get: () => 120 },
		buffered: {
			configurable: true,
			get: () =>
				({
					length: 1,
					start: () => 0,
					end: () => 60
				}) as unknown as TimeRanges
		},
		paused: {
			configurable: true,
			get: () => paused
		}
	});

	media.play = () => {
		paused = false;
		media.dispatchEvent(new Event('play'));
		return Promise.resolve();
	};
	media.pause = () => {
		paused = true;
		media.dispatchEvent(new Event('pause'));
	};

	return media;
}

const ITEM: BaseItemDto = {
	Id: 'movie-37',
	Name: 'Harbor Lights',
	Type: 'Movie',
	MediaType: 'Video',
	RunTimeTicks: 1_200_000_000,
	Chapters: [
		{ Name: 'Opening', StartPositionTicks: 0 },
		{ Name: 'Middle', StartPositionTicks: 600_000_000 }
	],
	Trickplay: {
		'ms-1': {
			'160': { Width: 160, Height: 90, TileWidth: 2, TileHeight: 2, Interval: 10_000 }
		}
	}
};

const AUDIO_TRACKS: AudioTrackInfo[] = [
	{
		index: 1,
		kind: 'audio',
		language: 'eng',
		displayTitle: 'English - AAC - Stereo',
		codec: 'aac',
		profile: 'LC',
		channels: 2,
		isDefault: true,
		isForced: false,
		stream: { Type: 'Audio', Index: 1 }
	},
	{
		index: 2,
		kind: 'audio',
		language: 'fre',
		displayTitle: 'Français - DTS - 5.1',
		codec: 'dts',
		profile: null,
		channels: 6,
		isDefault: false,
		isForced: false,
		stream: { Type: 'Audio', Index: 2 }
	}
];

const SUBTITLE_TRACKS: SubtitleTrackInfo[] = [
	{
		index: 3,
		kind: 'subtitle',
		language: 'fre',
		displayTitle: 'Français (SRT)',
		codec: 'subrip',
		isDefault: true,
		isForced: false,
		isExternal: true,
		deliveryMethod: 'External',
		stream: { Type: 'Subtitle', Index: 3, DisplayTitle: 'Français (SRT)' }
	}
];

interface RenderedOptions {
	media?: HTMLMediaElement;
	container?: HTMLDivElement;
	scheduler?: Scheduler;
	item?: BaseItemDto | null;
	onSelectAudio?: (index: number) => void;
	onSelectSubtitle?: (index: number) => void;
	qualityOptions?: readonly { name: string; bitrate: number; selected?: boolean }[];
	onSelectQuality?: (bitrate: number) => void;
	onSubtitleOffsetChange?: (delta: number) => void;
	onSubtitleSizeChange?: (direction: -1 | 1) => void;
	subtitleOffset?: number;
	subtitleAppearance?: { textSize: string };
	onNextEpisode?: () => void;
	onClose?: () => void;
	prefsStore?: { get: (pref: unknown) => unknown; set: (pref: unknown, value: unknown) => void };
	hasNextEpisode?: boolean;
	audioTracks?: AudioTrackInfo[];
	subtitleTracks?: SubtitleTrackInfo[];
}

async function renderOsd(options: RenderedOptions = {}) {
	const media = options.media ?? makeMedia();
	const container = options.container ?? document.createElement('div');
	container.append(media);
	document.body.append(container);

	const scheduler = options.scheduler ?? manualScheduler();
	const view = await renderWithProviders(PlayerOsd, {
		props: {
			media,
			container,
			item: options.item === undefined ? ITEM : options.item,
			mediaSourceId: 'ms-1',
			baseUrl: 'http://jellyfin.test',
			accessToken: 'token',
			audioTracks: options.audioTracks ?? AUDIO_TRACKS,
			subtitleTracks: options.subtitleTracks ?? SUBTITLE_TRACKS,
			selectedAudioIndex: 1,
			selectedSubtitleIndex: 3,
			hasNextEpisode: options.hasNextEpisode ?? false,
			nextEpisodeLabel: options.hasNextEpisode ? 'Episode 2' : null,
			prefsStore: (options.prefsStore ?? { get: () => 1, set: () => undefined }) as never,
			scheduler: scheduler as never,
			onSelectAudio: options.onSelectAudio,
			onSelectSubtitle: options.onSelectSubtitle,
			qualityOptions: options.qualityOptions,
			onSelectQuality: options.onSelectQuality,
			onSubtitleOffsetChange: options.onSubtitleOffsetChange,
			onSubtitleSizeChange: options.onSubtitleSizeChange,
			subtitleOffset: options.subtitleOffset ?? 0,
			subtitleAppearance: (options.subtitleAppearance ?? { textSize: '' }) as never,
			onNextEpisode: options.onNextEpisode,
			onClose: options.onClose
		}
	});

	return { view, media, container, scheduler };
}

let service: InputService;

beforeEach(() => {
	service = createInputService();
	service.start();
	setInputService(service);
	const enabled = Object.getOwnPropertyDescriptor(document, 'pictureInPictureEnabled');
	void enabled;
});

afterEach(() => {
	service.stop();
	setInputService(null);
	document.body.innerHTML = '';
});

describe('helpers OSD', () => {
	it('cite le délai de la référence : 3 000 ms', () => {
		expect(OSD_HIDE_DELAY_MS).toBe(3000);
	});

	it('formate les durées avec chiffres tabulaires', () => {
		expect(formatPlaybackTime(0)).toBe('0:00');
		expect(formatPlaybackTime(65.9)).toBe('1:05');
		expect(formatPlaybackTime(3725)).toBe('1:02:05');
		expect(formatPlaybackTime(Number.NaN)).toBe('0:00');
	});

	it('calcule les marqueurs de chapitres sur la durée totale', () => {
		const markers = chapterMarkers(ITEM.Chapters, ITEM.RunTimeTicks);
		expect(markers).toHaveLength(2);
		expect(markers[1]).toMatchObject({ name: 'Middle', percent: 50 });
	});

	it('applique la courbe cubique du volume de la référence', () => {
		expect(sliderToVolume(50)).toBeCloseTo(0.125, 6);
		expect(volumeToSlider(0.125)).toBeCloseTo(50, 6);
	});

	it('choisit la meilleure planche trickplay sous le plafond', () => {
		const choice = pickTrickplayInfo(
			{ '80': { Width: 80 }, '160': { Width: 160 }, '640': { Width: 640 } },
			200
		);
		expect(choice?.width).toBe(160);
	});

	it('découpe la planche trickplay et construit l’URL de la référence', () => {
		const tile = trickplayTile({ Width: 160, Height: 90, TileWidth: 2, TileHeight: 2, Interval: 10_000 }, 60);
		expect(tile).toEqual({ index: 1, offsetX: 0, offsetY: -90 });

		const url = trickplayUrl('http://jellyfin.test/', 'movie-37', 'ms-1', 160, 2, 'token');
		expect(url).toBe(
			'http://jellyfin.test/Videos/movie-37/Trickplay/160/2.jpg?ApiKey=token&MediaSourceId=ms-1'
		);
	});
});

describe('OSD — auto-masquage', () => {
	it('planifie le masquage à 3 000 ms, puis masque sans perdre le focus', async () => {
		const { view, scheduler } = await renderOsd();

		expect(scheduler.delays).toContain(3000);
		const root = view.getByTestId('player-osd');
		expect(root.getAttribute('data-visible')).toBe('true');

		view.getByTestId('osd-playpause').focus();
		scheduler.fire();
		await tick();
		// Le focus est dans l'OSD : le masquage est reporté, pas forcé.
		expect(root.getAttribute('data-visible')).toBe('true');

		await fireEvent.focusOut(view.getByTestId('osd-playpause'));
		scheduler.fire();
		await tick();
		expect(root.getAttribute('data-visible')).toBe('false');
		expect(root.hasAttribute('inert')).toBe(true);
	});

	it('un clic souris ne gèle pas l’OSD', async () => {
		const { view, container, scheduler } = await renderOsd();
		const root = view.getByTestId('player-osd');

		// Le clic laisse le focus sur le bouton, mais l'OSD doit quand même
		// se masquer (sinon la barre reste affichée tout le film).
		await fireEvent.pointerDown(container);
		view.getByTestId('osd-playpause').focus();
		scheduler.fire();
		await tick();

		expect(root.getAttribute('data-visible')).toBe('false');
	});

	it('réapparaît au mouvement de souris au-delà de 10 px', async () => {
		const { view, container, scheduler } = await renderOsd();
		scheduler.fire();
		await tick();
		const root = view.getByTestId('player-osd');
		expect(root.getAttribute('data-visible')).toBe('false');

		await fireEvent.pointerMove(container, { clientX: 40, clientY: 40 });
		expect(root.getAttribute('data-visible')).toBe('false');

		await fireEvent.pointerMove(container, { clientX: 55, clientY: 55 });
		expect(root.getAttribute('data-visible')).toBe('true');
	});

	it('ne masque pas quand un menu est ouvert et relance après fermeture', async () => {
		const { view, scheduler } = await renderOsd();
		scheduler.fire();
		await fireEvent.click(view.getByTestId('osd-playpause'));

		await fireEvent.click(view.getByTestId('osd-audio'));
		expect(view.getByTestId('osd-audio-menu')).toBeInTheDocument();
		expect(scheduler.pending).toBe(0);

		await fireEvent.click(view.getByTestId('osd-menu-close'));
		expect(view.queryByTestId('osd-audio-menu')).not.toBeInTheDocument();
		expect(scheduler.pending).toBe(1);
	});
});

describe('OSD — contrôles', () => {
	it('bascule lecture/pause et met à jour le libellé', async () => {
		const { view, media } = await renderOsd();
		const play = view.getByTestId('osd-playpause');
		const playSpy = mock(media.play);
		const pauseSpy = mock(media.pause);
		media.play = playSpy;
		media.pause = pauseSpy;

		expect(play).toHaveAttribute('aria-label', 'Lire');
		await fireEvent.click(play);
		expect(playSpy).toHaveBeenCalledTimes(1);
		expect(play).toHaveAttribute('aria-label', 'Pause');

		await fireEvent.click(play);
		expect(pauseSpy).toHaveBeenCalledTimes(1);
		expect(play).toHaveAttribute('aria-label', 'Lire');
	});

	it('recule de 10 s et avance de 30 s (valeurs de la référence), borné', async () => {
		const { view, media } = await renderOsd();
		media.currentTime = 50;

		await fireEvent.click(view.getByTestId('osd-rewind'));
		expect(media.currentTime).toBe(40);

		await fireEvent.click(view.getByTestId('osd-forward'));
		expect(media.currentTime).toBe(70);

		media.currentTime = 110;
		await fireEvent.click(view.getByTestId('osd-forward'));
		expect(media.currentTime).toBe(120);
	});

	it('règle le volume (courbe cubique) et mémorise la valeur', async () => {
		const set = mock(() => undefined);
		const { view, media } = await renderOsd({
			prefsStore: { get: () => 1, set }
		});

		await fireEvent.input(view.getByTestId('osd-volume'), { target: { value: '50' } });
		expect(media.volume).toBeCloseTo(0.125, 6);
		expect(set).toHaveBeenCalledWith(prefs.volume, 0.125);
	});

	it('coupe et rétablit le son sans perdre le volume mémorisé', async () => {
		const { view, media } = await renderOsd();
		media.volume = 0.5;

		await fireEvent.click(view.getByTestId('osd-mute'));
		expect(media.muted).toBe(true);
		expect(media.volume).toBe(0.5);

		await fireEvent.click(view.getByTestId('osd-mute'));
		expect(media.muted).toBe(false);
		expect(media.volume).toBe(0.5);
	});

	it('applique la vitesse choisie dans le menu', async () => {
		const { view, media } = await renderOsd();

		await fireEvent.click(view.getByTestId('osd-rate'));
		await fireEvent.click(view.getByTestId('osd-rate-option-1.5'));

		expect(media.playbackRate).toBe(1.5);
		expect(view.queryByTestId('osd-rate-menu')).not.toBeInTheDocument();
	});

	it('demande le plein écran sur le conteneur et dégrade sans API', async () => {
		const { view, container } = await renderOsd();
		const request = mock(() => Promise.resolve());
		(container as HTMLDivElement & { requestFullscreen: () => Promise<void> }).requestFullscreen =
			request;

		await fireEvent.click(view.getByTestId('osd-fullscreen'));
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('replie sur un plein écran CSS quand l’API manque, Échap en sort', async () => {
		const { view, container } = await renderOsd();

		await fireEvent.click(view.getByTestId('osd-fullscreen'));

		expect(container.classList.contains(PSEUDO_FULLSCREEN_CLASS)).toBe(true);
		expect(view.getByTestId('osd-fullscreen').getAttribute('aria-pressed')).toBe('true');

		await fireEvent.keyDown(window, { key: 'Escape' });
		await tick();
		await tick();

		expect(container.classList.contains(PSEUDO_FULLSCREEN_CLASS)).toBe(false);
		expect(view.getByTestId('osd-fullscreen').getAttribute('aria-pressed')).toBe('false');
	});

	it('replie aussi quand requestFullscreen est refusé', async () => {
		const { view, container } = await renderOsd();
		(
			container as HTMLDivElement & { requestFullscreen: () => Promise<void> }
		).requestFullscreen = mock(() => Promise.reject(new Error('denied')));

		await fireEvent.click(view.getByTestId('osd-fullscreen'));
		// Le gestionnaire est asynchrone : laisser le rejet être rattrapé.
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(container.classList.contains(PSEUDO_FULLSCREEN_CLASS)).toBe(true);
	});

	it('préfère la variante WebKit quand elle seule existe (Safari/iPadOS)', async () => {
		const { view, container } = await renderOsd();
		const request = mock(() => Promise.resolve());
		(
			container as HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }
		).webkitRequestFullscreen = request;

		await fireEvent.click(view.getByTestId('osd-fullscreen'));

		expect(request).toHaveBeenCalledTimes(1);
		expect(container.classList.contains(PSEUDO_FULLSCREEN_CLASS)).toBe(false);
	});

	it('affiche le menu Qualité et remonte le débit choisi', async () => {
		const onSelectQuality = mock((bitrate: number) => bitrate);
		const { view } = await renderOsd({
			onSelectQuality,
			qualityOptions: [
				{ name: 'Auto', bitrate: 0, selected: true },
				{ name: '10 Mbps', bitrate: 10_000_000 },
				{ name: '4 Mbps', bitrate: 4_000_000 }
			]
		});

		await fireEvent.click(view.getByTestId('osd-quality'));

		const menu = view.getByTestId('osd-quality-menu');
		expect(menu.getAttribute('aria-label')).toBe('Qualité');
		expect(view.getByTestId('osd-quality-option-0').getAttribute('aria-checked')).toBe('true');
		expect(view.getByTestId('osd-quality-option-0').textContent?.trim()).toBe('Auto');

		await fireEvent.click(view.getByTestId('osd-quality-option-4000000'));

		expect(onSelectQuality).toHaveBeenCalledWith(4_000_000);
		expect(view.queryByTestId('osd-quality-menu')).not.toBeInTheDocument();
	});

	it('propose PiP seulement quand le navigateur le supporte', async () => {
		Object.defineProperty(document, 'pictureInPictureEnabled', {
			configurable: true,
			value: true
		});
		const { view, media } = await renderOsd();
		const pip = mock(() => Promise.resolve());
		(media as HTMLMediaElement & { requestPictureInPicture: () => Promise<void> }).requestPictureInPicture =
			pip;

		await fireEvent.click(view.getByTestId('osd-pip'));
		expect(pip).toHaveBeenCalledTimes(1);

		Object.defineProperty(document, 'pictureInPictureEnabled', {
			configurable: true,
			value: undefined
		});
	});

	it('affiche l’épisode suivant et le déclenche', async () => {
		const onNextEpisode = mock(() => undefined);
		const { view } = await renderOsd({ hasNextEpisode: true, onNextEpisode });

		expect(view.getByTestId('osd-next-label')).toHaveTextContent('Episode 2');
		await fireEvent.click(view.getByTestId('osd-next-episode'));
		expect(onNextEpisode).toHaveBeenCalledTimes(1);
	});
});

describe('OSD — menus de pistes (#35)', () => {
	it('peuple le menu audio depuis les pistes réelles et applique le choix', async () => {
		const onSelectAudio = mock(() => undefined);
		const { view } = await renderOsd({ onSelectAudio });

		await fireEvent.click(view.getByTestId('osd-audio'));
		expect(view.getByRole('menuitemradio', { name: 'English - AAC - Stereo' })).toBeInTheDocument();
		expect(view.getByRole('menuitemradio', { name: 'Français - DTS - 5.1' })).toBeInTheDocument();

		await fireEvent.click(view.getByTestId('osd-audio-option-2'));
		expect(onSelectAudio).toHaveBeenCalledWith(2);
		expect(view.queryByTestId('osd-audio-menu')).not.toBeInTheDocument();
	});

	it('peuple le menu sous-titres avec « Désactivés » et applique le choix', async () => {
		const onSelectSubtitle = mock(() => undefined);
		const { view } = await renderOsd({ onSelectSubtitle });

		await fireEvent.click(view.getByTestId('osd-subtitles'));
		expect(view.getByTestId('osd-subtitle-option-off')).toHaveTextContent('Désactivés');
		expect(view.getByRole('menuitemradio', { name: /Français \(SRT\)/ })).toBeInTheDocument();

		await fireEvent.click(view.getByTestId('osd-subtitle-option-off'));
		expect(onSelectSubtitle).toHaveBeenCalledWith(-1);
	});

	it('expose le décalage et la taille dans le menu, sans bouton flottant', async () => {
		const onSubtitleOffsetChange = mock(() => undefined);
		const onSubtitleSizeChange = mock(() => undefined);
		const { view } = await renderOsd({
			subtitleOffset: 1.5,
			subtitleAppearance: { textSize: 'large' },
			onSubtitleOffsetChange,
			onSubtitleSizeChange
		});

		await fireEvent.click(view.getByTestId('osd-subtitles'));

		expect(view.getByTestId('osd-subtitle-offset-value')).toHaveTextContent('+1.5 s');
		expect(view.getByTestId('osd-subtitle-size-value')).toHaveTextContent('large');

		await fireEvent.click(view.getByTestId('osd-subtitle-offset-decrease'));
		expect(onSubtitleOffsetChange).toHaveBeenCalledWith(-0.5);

		await fireEvent.click(view.getByTestId('osd-subtitle-size-increase'));
		expect(onSubtitleSizeChange).toHaveBeenCalledWith(1);
	});
});

describe('OSD — barre de progression', () => {
	it('expose role=slider et la valeur accessible', async () => {
		const { view, media } = await renderOsd();
		media.currentTime = 30;
		await fireEvent.timeUpdate(media);

		const slider = view.getByRole('slider', { name: 'Position de lecture' });
		expect(slider).toHaveAttribute('aria-valuemin', '0');
		expect(slider).toHaveAttribute('aria-valuemax', '120');
		expect(slider).toHaveAttribute('aria-valuenow', '30');
		expect(slider).toHaveAttribute('aria-valuetext', '0:30 / 2:00');
	});

	it('seek au clic et au clavier (flèches)', async () => {
		const { view, media } = await renderOsd();
		const slider = view.getByTestId('osd-progress');
		slider.getBoundingClientRect = () =>
			({ left: 0, width: 200, top: 0, height: 44 }) as DOMRect;

		await fireEvent.pointerDown(slider, { clientX: 100, pointerId: 1 });
		await fireEvent.pointerUp(slider, { clientX: 100, pointerId: 1 });
		expect(media.currentTime).toBeCloseTo(60, 3);

		media.currentTime = 10;
		await fireEvent.keyDown(slider, { key: 'ArrowRight' });
		expect(media.currentTime).toBe(15);
	});

	it('affiche les marqueurs de chapitres', async () => {
		const { view } = await renderOsd();
		expect(view.getByTestId('osd-chapter-marker-0')).toBeInTheDocument();
		expect(view.getByTestId('osd-chapter-marker-1')).toHaveStyle({ left: '50%' });
	});

	it('affiche la vignette trickplay au survol quand le serveur en fournit', async () => {
		const { view } = await renderOsd();
		const slider = view.getByTestId('osd-progress');
		slider.getBoundingClientRect = () =>
			({ left: 0, width: 200, top: 0, height: 44 }) as DOMRect;

		await fireEvent.pointerMove(slider, { clientX: 100 });
		const bubble = view.getByTestId('osd-trickplay');
		expect(bubble).toBeInTheDocument();
		expect(bubble.getAttribute('style')).toContain('Trickplay/160/1.jpg');
		expect(view.getByTestId('osd-hover-chapter')).toHaveTextContent('Middle');
	});

	it('n’invente pas de vignette sans trickplay serveur', async () => {
		const { view } = await renderOsd({ item: { ...ITEM, Trickplay: undefined } });
		const slider = view.getByTestId('osd-progress');
		slider.getBoundingClientRect = () =>
			({ left: 0, width: 200, top: 0, height: 44 }) as DOMRect;

		await fireEvent.pointerMove(slider, { clientX: 100 });
		expect(view.queryByTestId('osd-trickplay')).not.toBeInTheDocument();
	});
});

describe('OSD — clavier et focus', () => {
	it('Échap ferme le menu, puis masque l’OSD, puis quitte', async () => {
		const onClose = mock(() => undefined);
		const { view } = await renderOsd({ onClose });

		await fireEvent.click(view.getByTestId('osd-audio'));
		const option = view.getByTestId('osd-audio-option-1');
		option.focus();
		await fireEvent.keyDown(option, { key: 'Escape', code: 'Escape', bubbles: true });

		expect(view.queryByTestId('osd-audio-menu')).not.toBeInTheDocument();
		expect(view.getByTestId('player-osd')).toHaveAttribute('data-visible', 'true');

		await fireEvent.keyDown(window, { key: 'Escape', code: 'Escape', bubbles: true });
		expect(view.getByTestId('player-osd')).toHaveAttribute('data-visible', 'false');
		expect(onClose).not.toHaveBeenCalled();

		await fireEvent.keyDown(window, { key: 'Escape', code: 'Escape', bubbles: true });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('Espace bascule la lecture, J/L seekent, M coupe le son', async () => {
		const { media } = await renderOsd();
		media.currentTime = 50;

		await fireEvent.keyDown(window, { key: ' ', code: 'Space', bubbles: true });
		expect(media.paused).toBe(false);

		await fireEvent.keyDown(window, { key: 'j', code: 'KeyJ', bubbles: true });
		expect(media.currentTime).toBe(40);

		await fireEvent.keyDown(window, { key: 'l', code: 'KeyL', bubbles: true });
		expect(media.currentTime).toBe(70);

		await fireEvent.keyDown(window, { key: 'm', code: 'KeyM', bubbles: true });
		expect(media.muted).toBe(true);
	});

	it('n’intercepte aucune touche quand un menu a le focus', async () => {
		const { view, media } = await renderOsd();
		await fireEvent.click(view.getByTestId('osd-audio'));
		const option = view.getByTestId('osd-audio-option-1');
		option.focus();
		const before = media.currentTime;

		await fireEvent.keyDown(option, { key: 'l', code: 'KeyL', bubbles: true });
		expect(media.currentTime).toBe(before);
	});
});

describe('OSD — lecture en direct', () => {
	function liveMedia(): HTMLMediaElement {
		const media = document.createElement('video');
		let currentTime = 120;

		Object.defineProperties(media, {
			currentTime: {
				configurable: true,
				get: () => currentTime,
				set: (value: number) => {
					currentTime = value;
				}
			},
			duration: { configurable: true, get: () => Number.POSITIVE_INFINITY },
			seekable: {
				configurable: true,
				get: () =>
					({
						length: 1,
						start: () => 100,
						end: () => 130
					}) as unknown as TimeRanges
			},
			paused: { configurable: true, get: () => false }
		});

		return media;
	}

	it('borne le seek à la fenêtre du buffer quand le direct n’a pas de durée', () => {
		const media = liveMedia();
		const osd = new PlayerOsdController({
			scheduler: { set: () => undefined, clear: () => undefined }
		});
		osd.attach(media);
		osd.syncFromMedia();

		expect(osd.duration).toBe(0);
		osd.seekTo(500);
		expect(media.currentTime).toBe(130);

		osd.seekTo(10);
		expect(media.currentTime).toBe(100);

		osd.seekBy(60);
		expect(media.currentTime).toBe(130);
	});
});
