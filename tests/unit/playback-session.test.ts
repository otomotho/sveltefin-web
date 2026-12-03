import { describe, expect, it } from 'bun:test';

import { PlaybackSession, getPlaybackSession } from '#lib/playback/playback-session.svelte.js';

describe('session de lecture — une seule sortie média', () => {
	it('réclame une sortie et la libère', () => {
		const session = new PlaybackSession();

		expect(session.active).toBeNull();
		session.claim('audio');
		expect(session.active).toBe('audio');
		session.release('audio');
		expect(session.active).toBeNull();
	});

	it('vidéo → audio : l’audio prend la main, la vidéo est prévenue une fois', () => {
		const session = new PlaybackSession();
		let stopped = 0;
		session.register('video', () => {
			stopped += 1;
		});
		session.register('audio', () => undefined);

		session.claim('video');
		expect(session.active).toBe('video');

		session.claim('audio');
		expect(session.active).toBe('audio');
		expect(stopped).toBe(1);
	});

	it('audio → vidéo : la musique est prévenue une fois', () => {
		const session = new PlaybackSession();
		let paused = 0;
		session.register('audio', () => {
			paused += 1;
		});
		session.register('video', () => undefined);

		session.claim('audio');
		session.claim('video');

		expect(session.active).toBe('video');
		expect(paused).toBe(1);
	});

	it('réclamer la même sortie ne prévient personne', () => {
		const session = new PlaybackSession();
		let calls = 0;
		session.register('video', () => {
			calls += 1;
		});

		session.claim('video');
		session.claim('video');
		session.claim('video');

		expect(calls).toBe(0);
		expect(session.active).toBe('video');
	});

	it('un participant désinscrit ne reçoit plus de préemption', () => {
		const session = new PlaybackSession();
		let calls = 0;
		const unregister = session.register('video', () => {
			calls += 1;
		});

		unregister();
		session.claim('video');
		session.claim('audio');

		expect(calls).toBe(0);
	});

	it('release n’efface que le type propriétaire', () => {
		const session = new PlaybackSession();

		session.claim('audio');
		session.release('video');
		expect(session.active).toBe('audio');

		session.release('audio');
		expect(session.active).toBeNull();
	});

	it('un préempt qui relâche la session ne casse pas la prise de main', () => {
		const session = new PlaybackSession();
		session.register('video', () => session.release('video'));

		session.claim('video');
		session.claim('audio');

		expect(session.active).toBe('audio');
	});

	it('le cast prend la main sur la vidéo locale, puis lui rend', () => {
		const session = new PlaybackSession();
		let pausedForCast = 0;
		session.register('video', () => {
			pausedForCast += 1;
		});
		session.register('cast', () => undefined);

		session.claim('video');
		session.claim('cast');
		expect(pausedForCast).toBe(1);
		expect(session.active).toBe('cast');

		// Retour au lecteur local après déconnexion du receiver.
		session.release('cast');
		expect(session.active).toBeNull();
		session.claim('video');
		expect(session.active).toBe('video');
	});

	it('getPlaybackSession rend toujours la même instance', () => {
		expect(getPlaybackSession()).toBe(getPlaybackSession());
	});
});
