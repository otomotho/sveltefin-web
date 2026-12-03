import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';

import DirectPlayer from '../../src/lib/playback/DirectPlayer.svelte';
import type { PlaybackDecision } from '../../src/lib/playback/index.js';
import { renderWithProviders } from '../helpers/render';

const DIRECT_URL = 'http://jellyfin.test/Videos/movie-1/stream.mp4?Static=true&mediaSourceId=ms-1';

function decision(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
	return {
		mode: 'direct',
		url: DIRECT_URL,
		reasons: [],
		mediaSourceId: 'ms-1',
		audioIndex: 1,
		subtitleIndex: null,
		mediaSource: {
			Id: 'ms-1',
			Container: 'mp4',
			SupportsDirectPlay: true,
			SupportsDirectStream: true,
			MediaStreams: []
		},
		mimeType: 'video/mp4',
		...overrides
	};
}

describe('DirectPlayer — lecture directe sans transcodage', () => {
	it('monte une vidéo avec la source exacte de la décision', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision(), autoplay: false }
		});

		const video = view.getByTestId('direct-media') as HTMLVideoElement;
		expect(video.tagName).toBe('VIDEO');
		expect(video.getAttribute('src')).toBe(DIRECT_URL);
		expect(video.getAttribute('type')).toBe('video/mp4');
		expect(video.hasAttribute('controls')).toBe(false);
		expect(view.container.querySelector('video')).toBe(video);
	});

	it('lit un flux remuxé avec Static=true dans une balise vidéo', async () => {
		const remuxUrl =
			'http://jellyfin.test/Videos/movie-1/stream.mkv?Static=true&mediaSourceId=ms-2';
		const view = await renderWithProviders(DirectPlayer, {
			props: {
				decision: decision({
					mode: 'remux',
					url: remuxUrl,
					mediaSourceId: 'ms-2',
					mimeType: 'video/x-matroska',
					mediaSource: { Id: 'ms-2', Container: 'mkv', MediaStreams: [] }
				}),
				autoplay: false
			}
		});

		const video = view.getByTestId('direct-media') as HTMLVideoElement;
		expect(video.getAttribute('src')).toContain('Static=true');
		expect(video.getAttribute('src')).toBe(remuxUrl);
	});

	it('utilise un élément audio quand le média est sonore', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision({ mimeType: 'audio/mpeg' }), kind: 'audio', autoplay: false }
		});

		const audio = view.getByTestId('direct-media');
		expect(audio.tagName).toBe('AUDIO');
		expect(view.container.querySelector('video')).toBeNull();
	});

	it('affiche une erreur explicite pour une décision transcode, sans lecteur', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: {
				decision: decision({
					mode: 'transcode',
					url: 'http://jellyfin.test/Videos/movie-1/master.m3u8?api_key=secret',
					reasons: ['ContainerNotSupported'],
					mimeType: 'application/x-mpegURL'
				}),
				autoplay: false
			}
		});

		const alert = view.getByRole('alert');
		expect(alert).toHaveTextContent('transcription');
		expect(alert).toHaveTextContent('ContainerNotSupported');
		expect(view.queryByTestId('direct-media')).not.toBeInTheDocument();
		expect(view.container.querySelector('video')).toBeNull();
		// L'URL de transcode (et son jeton) n'est jamais rendue.
		expect(view.container.textContent).not.toContain('master.m3u8');
		expect(view.container.textContent).not.toContain('secret');
	});

	it('refuse une décision directe sans source et ne monte aucun lecteur vide', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision({ url: '' }), autoplay: false }
		});

		expect(view.getByRole('alert')).toHaveTextContent('source');
		expect(view.container.querySelector('video')).toBeNull();
	});

	it('reprend à startPositionTicks sur loadedmetadata', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision(), startPositionTicks: 12_500_000, autoplay: false }
		});

		const video = view.getByTestId('direct-media') as HTMLVideoElement;
		await fireEvent.loadedMetadata(video);

		expect(video.currentTime).toBeCloseTo(1.25, 5);
	});

	it('passe à l’état d’erreur quand le média ne charge pas', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision(), autoplay: false }
		});

		await fireEvent.error(view.getByTestId('direct-media'));

		expect(view.getByRole('alert')).toHaveTextContent('n’a pas pu être chargé');
		expect(view.queryByTestId('direct-media')).not.toBeInTheDocument();
	});

	it('signale un flux interrompu sans démonter le lecteur', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision(), autoplay: false }
		});

		await fireEvent.stalled(view.getByTestId('direct-media'));

		expect(view.getByRole('status')).toHaveTextContent('interrompue');
		expect(view.getByTestId('direct-media')).toBeInTheDocument();
	});

	it('remet l’état à zéro quand la décision change', async () => {
		const view = await renderWithProviders(DirectPlayer, {
			props: { decision: decision(), autoplay: false }
		});

		await fireEvent.error(view.getByTestId('direct-media'));
		expect(view.getByRole('alert')).toBeInTheDocument();

		await view.rerender({
			decision: decision({
				url: DIRECT_URL.replace('ms-1', 'ms-9'),
				mediaSourceId: 'ms-9',
				mediaSource: { Id: 'ms-9', Container: 'mp4', MediaStreams: [] }
			}),
			autoplay: false
		});

		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		expect(view.getByTestId('direct-media')).toHaveAttribute(
			'src',
			DIRECT_URL.replace('ms-1', 'ms-9')
		);
	});
});
