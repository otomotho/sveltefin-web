import { describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { MediaStream } from '../../src/lib/api/index.js';
import SubtitleOverlay from '../../src/lib/playback/SubtitleOverlay.svelte';
import { createPrefsStore } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import { renderWithProviders } from '../helpers/render';

const USER = 'user-34';
const BASE_URL = 'http://jellyfin.test';

const SRT = readFileSync(
	fileURLToPath(new URL('../fixtures/subtitles/harbor-lights.fr.srt', import.meta.url)),
	'utf8'
);
const VTT = readFileSync(
	fileURLToPath(new URL('../fixtures/subtitles/harbor-lights.fr.vtt', import.meta.url)),
	'utf8'
);
const ASS = readFileSync(
	fileURLToPath(new URL('../fixtures/subtitles/harbor-lights.fr.ass', import.meta.url)),
	'utf8'
);

function track(overrides: Partial<MediaStream> = {}): MediaStream {
	return {
		Type: 'Subtitle',
		Index: 2,
		Codec: 'subrip',
		Language: 'fre',
		DisplayTitle: 'Français',
		IsTextSubtitleStream: true,
		DeliveryMethod: 'External',
		DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/2/Stream.vtt',
		...overrides
	} as MediaStream;
}

function mediaSource(streams: MediaStream[]) {
	return {
		Id: 'ms-1',
		MediaStreams: streams,
		MediaAttachments: [],
		DefaultSubtitleStreamIndex: streams[0]?.Index ?? null
	};
}

function mediaElement(currentTime = 1.5): HTMLVideoElement {
	const element = document.createElement('video');
	document.body.appendChild(element);
	Object.defineProperty(element, 'currentTime', { value: currentTime, writable: true });
	return element;
}

function at(media: HTMLVideoElement, seconds: number): void {
	media.currentTime = seconds;
	media.dispatchEvent(new Event('timeupdate'));
}

function setup(overrides: Record<string, unknown> = {}) {
	const storage = memoryStorage();
	const prefsStore = createPrefsStore({ storage, userId: USER });
	const media = mediaElement();

	return {
		storage,
		prefsStore,
		media,
		props: {
			media,
			mediaSource: mediaSource([track()]),
			itemId: 'movie-1',
			baseUrl: BASE_URL,
			accessToken: 'secret',
			initialIndex: 2,
			prefsStore,
			fetchText: async () => VTT,
			...overrides
		}
	};
}

describe('SubtitleOverlay — texte au-dessus de la vidéo', () => {
	it('charge le DeliveryUrl et affiche le cue actif', async () => {
		const urls: string[] = [];
		const { props, media } = setup({
			fetchText: async (url: string) => {
				urls.push(url);
				return VTT;
			}
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(urls).toHaveLength(1));
		expect(new URL(urls[0]).pathname).toBe('/Videos/movie-1/ms-1/Subtitles/2/Stream.vtt');
		expect(new URL(urls[0]).searchParams.get('ApiKey')).toBe('secret');

		at(media, 1.5);
		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Le port au petit matin.')
		);
	});

	it('affiche les pistes SRT brutes d’un fichier externe', async () => {
		const { props, media } = setup({
			mediaSource: mediaSource([
				track({
					Codec: 'subrip',
					DeliveryUrl: 'https://subtitles.example/harbor.fr.srt',
					IsExternalUrl: true
				} as Partial<MediaStream>)
			]),
			fetchText: async () => SRT
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		at(media, 1.5);
		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Bienvenue à Harbor Lights')
		);
	});

	it('change de piste à chaud sans remonter l’élément média', async () => {
		const fetched: string[] = [];
		const { props, media } = setup({
			mediaSource: mediaSource([
				track({ Index: 2, DisplayTitle: 'Français' }),
				track({
					Index: 3,
					DisplayTitle: 'English',
					Language: 'eng',
					DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/3/Stream.vtt'
				})
			]),
			fetchText: async (url: string) => {
				fetched.push(url);
				return url.includes('/3/') ? 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nSecond track\n' : VTT;
			}
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		at(media, 1.5);
		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Le port au petit matin.')
		);

		await fireEvent.click(view.getByTestId('subtitle-toggle'));
		await fireEvent.click(view.getByTestId('subtitle-option-3'));

		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Second track')
		);
		expect(props.media).toBe(media);
		expect(fetched.some((url) => url.includes('/Subtitles/3/'))).toBe(true);
	});

	it('désactive proprement les sous-titres', async () => {
		const { props } = setup();
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(view.queryByTestId('subtitle-text')).not.toBeNull());

		await fireEvent.click(view.getByTestId('subtitle-toggle'));
		await fireEvent.click(view.getByTestId('subtitle-option-off'));

		await waitFor(() => expect(view.queryByTestId('subtitle-overlay')).toBeNull());
	});

	it('ne bloque pas la lecture quand le téléchargement échoue', async () => {
		const { props } = setup({
			fetchText: async () => {
				throw new Error('réseau');
			}
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(view.getByTestId('subtitle-error')).toBeTruthy());
		expect(view.queryByTestId('subtitle-overlay')).toBeNull();
	});
});

describe('SubtitleOverlay — ASS et formats image', () => {
	it('appelle libass avec le contenu ASS et les polices', async () => {
		const calls: Array<{ content: string; fonts?: readonly string[] }> = [];
		const { props, media } = setup({
			mediaSource: {
				...mediaSource([track({ Index: 3, Codec: 'ass', DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/3/Stream.ass' })]),
				MediaAttachments: [
					{ DeliveryUrl: '/Items/font-1/File', MimeType: 'font/ttf' },
					{ DeliveryUrl: '/Items/font-2/File', MimeType: 'application/x-truetype-font' }
				]
			},
			initialIndex: 3,
			fetchText: async () => ASS,
			loadAss: async (options: { content: string; fonts?: readonly string[] }) => {
				calls.push({ content: options.content, fonts: options.fonts });
				return { handle: { dispose() {}, setTimeOffset() {} } };
			}
		});
		void renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0].content).toBe(ASS);
		expect(calls[0].fonts).toHaveLength(2);
		expect(calls[0].fonts?.[0]).toBe(`${BASE_URL}/Items/font-1/File?ApiKey=secret`);
		void media;
	});

	it('replie en texte quand libass échoue', async () => {
		const { props, media } = setup({
			mediaSource: mediaSource([
				track({ Index: 3, Codec: 'ass', DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/3/Stream.ass' })
			]),
			initialIndex: 3,
			fetchText: async () => ASS,
			loadAss: async () => ({
				handle: null,
				error: new Error('libass indisponible'),
				fallbackCues: [
					{ start: 1, end: 4, text: 'Bienvenue à Harbor Lights' },
					{ start: 5.5, end: 7.25, text: 'Deuxième réplique\nsur deux lignes.' }
				]
			})
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		at(media, 1.5);
		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Bienvenue à Harbor Lights')
		);
	});

	it('rend une piste PGS externe avec libbitsub', async () => {
		const calls: Array<{
			subUrl: string;
			timeOffset: number;
			aspectMode?: string;
			video: HTMLVideoElement;
		}> = [];
		let disposed = 0;
		const { props, media } = setup({
			mediaSource: mediaSource([
				track({
					Index: 4,
					Codec: 'pgssub',
					IsTextSubtitleStream: false,
					DeliveryMethod: 'External',
					DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/4/Stream.sup'
				})
			]),
			initialIndex: 4,
			loadPgs: async (options: {
				subUrl: string;
				timeOffset?: number;
				aspectMode?: string;
				video: HTMLVideoElement;
			}) => {
				calls.push({
					subUrl: options.subUrl,
					timeOffset: options.timeOffset ?? 0,
					aspectMode: options.aspectMode,
					video: options.video
				});
				return {
					handle: {
						dispose() {
							disposed += 1;
						},
						setTimeOffset() {},
						setAspectMode() {}
					}
				};
			}
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(calls).toHaveLength(1));
		expect(new URL(calls[0].subUrl).pathname).toBe('/Videos/movie-1/ms-1/Subtitles/4/Stream.sup');
		expect(new URL(calls[0].subUrl).searchParams.get('ApiKey')).toBe('secret');
		expect(calls[0].timeOffset).toBe(0);
		expect(calls[0].aspectMode).toBe('contain');
		expect(calls[0].video).toBe(media);
		expect(view.queryByTestId('subtitle-notice')).toBeNull();

		view.unmount();
		expect(disposed).toBe(1);
	});

	it('signale une erreur sans bloquer la lecture si libbitsub échoue', async () => {
		const { props } = setup({
			mediaSource: mediaSource([
				track({
					Index: 4,
					Codec: 'pgssub',
					IsTextSubtitleStream: false,
					DeliveryMethod: 'External',
					DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/4/Stream.sup'
				})
			]),
			initialIndex: 4,
			loadPgs: async () => ({ handle: null, error: new Error('wasm indisponible') })
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(view.getByTestId('subtitle-error')).toBeTruthy());
		expect(view.queryByTestId('subtitle-overlay')).toBeNull();
	});

	it('ne tente jamais de rendre une piste PGS incrustée en JavaScript', async () => {
		let fetched = 0;
		let assCalls = 0;
		const { props } = setup({
			mediaSource: mediaSource([
				track({
					Index: 4,
					Codec: 'pgssub',
					IsTextSubtitleStream: false,
					DeliveryMethod: 'Encode'
				})
			]),
			initialIndex: 4,
			fetchText: async () => {
				fetched += 1;
				return '';
			},
			loadAss: async () => {
				assCalls += 1;
				return { handle: null };
			}
		});
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await waitFor(() => expect(view.getByTestId('subtitle-notice')).toBeTruthy());
		expect(fetched).toBe(0);
		expect(assCalls).toBe(0);
		expect(view.queryByTestId('subtitle-overlay')).toBeNull();
	});
});

describe('SubtitleOverlay — décalage et taille persistés par utilisateur', () => {
	it('persiste le décalage sous la clé utilisateur', async () => {
		const { props, storage, media } = setup();
		const view = await renderWithProviders(SubtitleOverlay, { props });

		at(media, 1.5);
		await waitFor(() => expect(view.queryByTestId('subtitle-overlay')).not.toBeNull());

		await fireEvent.click(view.getByTestId('subtitle-toggle'));
		await fireEvent.click(view.getByTestId('subtitle-offset-increase'));

		expect(storage.values.get(`${USER}-subtitleoffset`)).toBe('0.5');
		expect(view.getByTestId('subtitle-offset-value').textContent).toContain('0.5');
	});

	it('persiste la taille dans l’apparence de la référence', async () => {
		const { props, storage } = setup();
		const view = await renderWithProviders(SubtitleOverlay, { props });

		await fireEvent.click(view.getByTestId('subtitle-toggle'));
		await fireEvent.click(view.getByTestId('subtitle-size-increase'));

		const stored = JSON.parse(storage.values.get(`${USER}-localplayersubtitleappearance3`) ?? '{}');
		expect(stored.textSize).toBe('large');
		expect(
			await view.getByTestId('subtitle-text').getAttribute('style')
		).toContain('1.72em');
	});

	it('relit le décalage persisté au montage', async () => {
		const storage = memoryStorage({ [`${USER}-subtitleoffset`]: '1.5' });
		const prefsStore = createPrefsStore({ storage, userId: USER });
		const media = mediaElement(1.5);
		const view = await renderWithProviders(SubtitleOverlay, {
			props: {
				media,
				mediaSource: mediaSource([track()]),
				itemId: 'movie-1',
				baseUrl: BASE_URL,
				accessToken: 'secret',
				initialIndex: 2,
				prefsStore,
				fetchText: async () => VTT
			}
		});

		// video 1.5 s + offset 1.5 s = 3 s : le cue 1–3.5 s est affiché.
		at(media, 1.5);
		await waitFor(() =>
			expect(view.getByTestId('subtitle-text').textContent).toContain('Le port au petit matin.')
		);
		await fireEvent.click(view.getByTestId('subtitle-toggle'));
		expect(view.getByTestId('subtitle-offset-value').textContent).toContain('1.5');
	});
});
