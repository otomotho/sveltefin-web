import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import {
	bindMediaSession,
	createInputService,
	MEDIA_SESSION_ACTIONS,
	type MediaSessionLike,
	type PlaybackCommands
} from '#lib/input/index.js';

interface FakeSession {
	metadata: MediaMetadata | null;
	handlers: Map<string, (details?: MediaSessionActionDetails) => void>;
	setActionHandler: (action: string, handler: ((details?: MediaSessionActionDetails) => void) | null) => void;
	failOn: Set<string>;
}

function fakeSession(failOn: string[] = []): FakeSession {
	const handlers = new Map<string, (details?: MediaSessionActionDetails) => void>();
	return {
		metadata: null,
		handlers,
		failOn: new Set(failOn),
		setActionHandler(action, handler) {
			if (this.failOn.has(action) && handler) throw new Error(`unsupported ${action}`);
			if (handler) handlers.set(action, handler);
			else handlers.delete(action);
		}
	};
}

function fakeCommands(): PlaybackCommands & Record<string, ReturnType<typeof mock>> {
	return {
		play: mock(() => {}),
		pause: mock(() => {}),
		seekBackward: mock((_seconds?: number) => {}),
		seekForward: mock((_seconds?: number) => {}),
		previousTrack: mock(() => {}),
		nextTrack: mock(() => {})
	};
}

function actionDetails(action: MediaSessionAction, seekOffset?: number): MediaSessionActionDetails {
	return { action, seekOffset } as MediaSessionActionDetails;
}

describe('Media Session — actions', () => {
	it('enregistre les six actions du contrat', () => {
		const session = fakeSession();
		bindMediaSession(session as unknown as MediaSessionLike, fakeCommands());

		for (const action of MEDIA_SESSION_ACTIONS) {
			expect(session.handlers.has(action), action).toBe(true);
		}
		expect(MEDIA_SESSION_ACTIONS).toEqual([
			'play',
			'pause',
			'seekbackward',
			'seekforward',
			'previoustrack',
			'nexttrack'
		]);
	});

	it('relie chaque action aux commandes injectées', () => {
		const session = fakeSession();
		const commands = fakeCommands();
		bindMediaSession(session as unknown as MediaSessionLike, commands);

		session.handlers.get('play')?.();
		session.handlers.get('pause')?.();
		session.handlers.get('previoustrack')?.();
		session.handlers.get('nexttrack')?.();

		expect(commands.play).toHaveBeenCalledTimes(1);
		expect(commands.pause).toHaveBeenCalledTimes(1);
		expect(commands.previousTrack).toHaveBeenCalledTimes(1);
		expect(commands.nextTrack).toHaveBeenCalledTimes(1);
	});

	it('utilise le pas de seek fourni par le système ou la valeur par défaut', () => {
		const session = fakeSession();
		const commands = fakeCommands();
		bindMediaSession(session as unknown as MediaSessionLike, commands);

		session.handlers.get('seekbackward')?.(actionDetails('seekbackward'));
		session.handlers.get('seekforward')?.(actionDetails('seekforward', 30));

		expect(commands.seekBackward).toHaveBeenCalledWith(10);
		expect(commands.seekForward).toHaveBeenCalledWith(30);
	});

	it('ne casse pas les autres actions quand une action n’est pas supportée', () => {
		const session = fakeSession(['seekforward']);
		const commands = fakeCommands();
		const binding = bindMediaSession(session as unknown as MediaSessionLike, commands);

		expect(session.handlers.has('seekforward')).toBe(false);
		expect(session.handlers.has('play')).toBe(true);

		expect(() => binding.dispose()).not.toThrow();
	});
});

describe('Media Session — métadonnées', () => {
	it('publie puis efface les métadonnées', () => {
		const session = fakeSession();
		const binding = bindMediaSession(session as unknown as MediaSessionLike, fakeCommands());

		binding.setMetadata({
			title: 'Film',
			artist: 'Artiste',
			album: 'Album',
			artwork: [{ src: '/web/poster.jpg', sizes: '512x512' }]
		});

		expect(session.metadata).toMatchObject({
			title: 'Film',
			artist: 'Artiste',
			album: 'Album'
		});

		binding.setMetadata(null);
		expect(session.metadata).toBeNull();
	});

	it('retire tous les handlers et les métadonnées au démontage, une seule fois', () => {
		const session = fakeSession();
		const binding = bindMediaSession(session as unknown as MediaSessionLike, fakeCommands());
		binding.setMetadata({ title: 'Film' });

		binding.dispose();
		binding.dispose();

		expect(session.handlers.size).toBe(0);
		expect(session.metadata).toBeNull();
	});
});

describe('InputService — branchement Media Session', () => {
	let restore: (() => void) | null = null;

	afterEach(() => {
		restore?.();
		restore = null;
	});

	it('utilise navigator.mediaSession quand aucune session n’est injectée', () => {
		const session = fakeSession();
		const descriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
		Object.defineProperty(navigator, 'mediaSession', {
			configurable: true,
			value: session
		});
		restore = () => {
			if (descriptor) Object.defineProperty(navigator, 'mediaSession', descriptor);
			else Reflect.deleteProperty(navigator, 'mediaSession');
		};

		const commands = fakeCommands();
		const service = createInputService({ playback: commands });
		const stop = service.start();

		session.handlers.get('play')?.();
		expect(commands.play).toHaveBeenCalledTimes(1);

		stop();
		expect(session.handlers.size).toBe(0);
	});
});
