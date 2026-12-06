import { describe, expect, it } from 'bun:test';

import type { PlaybackSessionKind } from '../../src/lib/playback/playback-session.svelte.js';
import {
	RemoteReceiver,
	type RemoteDisplayMessage,
	type RemotePlayer
} from '../../src/lib/remote/receiver.js';

interface FakePlayer {
	readonly player: RemotePlayer;
	readonly calls: string[];
	volume: number;
	muted: boolean;
	playing: boolean;
	position: number;
}

function fakePlayer(kind: 'video' | 'audio' = 'video'): FakePlayer {
	const state = {
		volume: 0.5,
		muted: false,
		playing: true,
		position: 12_000_000
	};
	const calls: string[] = [];

	const player: RemotePlayer = {
		kind,
		pause() {
			state.playing = false;
			calls.push('pause');
		},
		unpause() {
			state.playing = true;
			calls.push('unpause');
		},
		stop() {
			state.playing = false;
			calls.push('stop');
		},
		seek(positionTicks) {
			state.position = positionTicks;
			calls.push(`seek:${positionTicks}`);
		},
		next() {
			calls.push('next');
		},
		previous() {
			calls.push('previous');
		},
		getPositionTicks: () => state.position,
		isPlaying: () => state.playing,
		getVolume: () => state.volume,
		setVolume(volume) {
			state.volume = volume;
			calls.push(`volume:${volume.toFixed(2)}`);
		},
		getMuted: () => state.muted,
		setMuted(muted) {
			state.muted = muted;
			calls.push(`muted:${muted}`);
		},
		toggleMute() {
			state.muted = !state.muted;
			calls.push(`muted:${state.muted}`);
		}
	};

	return {
		player,
		calls,
		get volume() {
			return state.volume;
		},
		set volume(value: number) {
			state.volume = value;
		},
		get muted() {
			return state.muted;
		},
		set muted(value: boolean) {
			state.muted = value;
		},
		get playing() {
			return state.playing;
		},
		set playing(value: boolean) {
			state.playing = value;
		},
		get position() {
			return state.position;
		},
		set position(value: number) {
			state.position = value;
		}
	};
}

function receiverFor(kind: PlaybackSessionKind | null) {
	return new RemoteReceiver({ getActiveKind: () => kind });
}

const identity = { deviceId: 'device-tv', sessionId: 'session-tv' };

describe('récepteur de télécommande — sélection du lecteur local', () => {
	it('choisit le lecteur qui possède la sortie et ignore le cast', () => {
		const video = fakePlayer('video');
		const audio = fakePlayer('audio');
		let kind: PlaybackSessionKind | null = 'video';
		const receiver = new RemoteReceiver({ getActiveKind: () => kind });

		receiver.register(video.player);
		receiver.register(audio.player);

		expect(receiver.active()?.kind).toBe('video');

		kind = 'audio';
		expect(receiver.active()?.kind).toBe('audio');

		kind = 'cast';
		expect(receiver.active()).toBeNull();

		kind = null;
		expect(receiver.active()).toBeNull();
	});

	it('retire un lecteur démonté', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		const unregister = receiver.register(video.player);

		unregister();
		expect(receiver.active()).toBeNull();
	});
});

describe('récepteur de télécommande — Playstate', () => {
	it('ne fait rien sans lecteur local actif', () => {
		const receiver = receiverFor(null);

		expect(receiver.applyPlaystate({ Command: 'Pause' }, identity)).toBe('no-player');
	});

	it('applique pause, reprise, lecture/pause, stop, seek et pistes', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		receiver.register(video.player);

		expect(receiver.applyPlaystate({ Command: 'Pause' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'Unpause' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'PlayPause' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'PlayPause' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'Seek', SeekPositionTicks: 42 }, identity)).toBe(
			'applied'
		);
		expect(receiver.applyPlaystate({ Command: 'NextTrack' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'PreviousTrack' }, identity)).toBe('applied');
		expect(receiver.applyPlaystate({ Command: 'Stop' }, identity)).toBe('applied');

		expect(video.calls).toEqual([
			'pause',
			'unpause',
			'pause',
			'unpause',
			'seek:42',
			'next',
			'previous',
			'stop'
		]);
	});

	it('refuse explicitement ce qui n’est pas applicable', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		receiver.register(video.player);

		expect(receiver.applyPlaystate({ Command: 'Rewind' }, identity)).toBe('unsupported');
		expect(receiver.applyPlaystate({ Command: 'FastForward' }, identity)).toBe('unsupported');
		expect(receiver.applyPlaystate({ Command: 'Seek' }, identity)).toBe('malformed');
		expect(receiver.applyPlaystate({ Command: 'Seek', SeekPositionTicks: -1 }, identity)).toBe(
			'malformed'
		);
		expect(receiver.applyPlaystate({}, identity)).toBe('malformed');
		expect(receiver.applyPlaystate(null, identity)).toBe('malformed');
		expect(video.calls).toEqual([]);
	});

	it('ignore une commande destinée à un autre appareil ou une autre session', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		receiver.register(video.player);

		const otherDevice = { ...identity, deviceId: 'device-phone' };
		expect(receiver.applyPlaystate({ Command: 'Pause', DeviceId: 'device-phone' }, identity)).toBe(
			'other-device'
		);
		expect(receiver.applyPlaystate({ Command: 'Pause', DeviceId: 'device-tv' }, otherDevice)).toBe(
			'other-device'
		);

		const otherSession = { ...identity, sessionId: 'session-autre' };
		expect(
			receiver.applyPlaystate({ Command: 'Pause', SessionId: 'session-autre' }, identity)
		).toBe('other-device');
		expect(
			receiver.applyPlaystate({ Command: 'Pause', SessionId: 'session-tv' }, otherSession)
		).toBe('other-device');

		expect(receiver.applyPlaystate({ Command: 'Pause' }, identity)).toBe('applied');
		expect(video.calls).toEqual(['pause']);
	});
});

describe('récepteur de télécommande — GeneralCommand', () => {
	it('affiche un message même sans lecture en cours', () => {
		const messages: RemoteDisplayMessage[] = [];
		const receiver = receiverFor(null);

		expect(
			receiver.applyGeneralCommand(
				{
					Name: 'DisplayMessage',
					Arguments: { Header: 'Salut', Text: 'Bienvenue', TimeoutMs: '5000' }
				},
				identity,
				(message) => messages.push(message)
			)
		).toBe('applied');

		expect(messages).toEqual([{ header: 'Salut', text: 'Bienvenue', timeoutMs: 5_000 }]);
		expect(receiver.applyGeneralCommand({ Name: 'DisplayMessage', Arguments: {} }, identity)).toBe(
			'malformed'
		);
	});

	it('applique lecture, volumes et sourdine au lecteur actif', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		receiver.register(video.player);

		expect(receiver.applyGeneralCommand({ Name: 'Play' }, identity)).toBe('applied');
		expect(
			receiver.applyGeneralCommand({ Name: 'SetVolume', Arguments: { Volume: '25' } }, identity)
		).toBe('applied');
		expect(receiver.applyGeneralCommand({ Name: 'VolumeUp' }, identity)).toBe('applied');
		expect(receiver.applyGeneralCommand({ Name: 'VolumeDown' }, identity)).toBe('applied');
		expect(receiver.applyGeneralCommand({ Name: 'Mute' }, identity)).toBe('applied');
		expect(receiver.applyGeneralCommand({ Name: 'Unmute' }, identity)).toBe('applied');
		expect(receiver.applyGeneralCommand({ Name: 'ToggleMute' }, identity)).toBe('applied');

		expect(video.calls).toEqual([
			'unpause',
			'volume:0.25',
			'volume:0.35',
			'volume:0.25',
			'muted:true',
			'muted:false',
			'muted:true'
		]);
		expect(video.playing).toBe(true);
	});

	it('refuse SendString et les commandes hors périmètre, sans effet partiel', () => {
		const video = fakePlayer('video');
		const receiver = receiverFor('video');
		receiver.register(video.player);

		expect(
			receiver.applyGeneralCommand({ Name: 'SendString', Arguments: { String: 'abc' } }, identity)
		).toBe('unsupported');
		expect(receiver.applyGeneralCommand({ Name: 'GoHome' }, identity)).toBe('unsupported');
		expect(receiver.applyGeneralCommand({ Name: 'MoveUp' }, identity)).toBe('unsupported');
		expect(
			receiver.applyGeneralCommand({ Name: 'SetVolume', Arguments: { Volume: 'fort' } }, identity)
		).toBe('malformed');
		expect(receiver.applyGeneralCommand(null, identity)).toBe('malformed');
		expect(video.calls).toEqual([]);
	});

	it('ignore un message destiné à un autre appareil', () => {
		const messages: RemoteDisplayMessage[] = [];
		const receiver = receiverFor(null);

		expect(
			receiver.applyGeneralCommand(
				{
					Name: 'DisplayMessage',
					Arguments: { Text: 'Coucou' },
					DeviceId: 'device-phone'
				},
				identity,
				(message) => messages.push(message)
			)
		).toBe('other-device');
		expect(messages).toEqual([]);
	});
});
