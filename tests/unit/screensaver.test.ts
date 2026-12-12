import { describe, expect, it } from 'bun:test';

import {
	SCREENSAVER_POLL_MS,
	REFERENCE_SCREENSAVER_TIME_SECONDS,
	backdropSlides,
	pickScreensaverPlugin,
	screensaverDelayMs,
	shouldShowScreensaver
} from '../../src/lib/playback/screensaver.js';
import {
	ScreensaverController,
	type ScreensaverScheduler
} from '../../src/lib/playback/screensaver.svelte.js';

interface IntervalEntry {
	readonly callback: () => void;
	readonly delay: number;
}

/** Ordonnanceur manuel : aucun timer réel, l'horloge avance explicitement. */
function manualScheduler(start = 0) {
	let now = start;
	let intervals: Array<IntervalEntry | null> = [];
	const delays: number[] = [];

	return {
		delays,
		get pending(): number {
			return intervals.filter(Boolean).length;
		},
		get current(): number {
			return now;
		},
		now(): number {
			return now;
		},
		advance(ms: number): void {
			now += ms;
		},
		setNow(value: number): void {
			now = value;
		},
		setInterval(callback: () => void, delay: number): IntervalEntry {
			const entry = { callback, delay };
			intervals.push(entry);
			delays.push(delay);
			return entry;
		},
		clearInterval(handle: unknown): void {
			intervals = intervals.map((entry) => (entry === handle ? null : entry));
		},
		fire(): void {
			for (const entry of intervals) {
				if (entry) entry.callback();
			}
		}
	} satisfies ScreensaverScheduler & {
		readonly pending: number;
		readonly current: number;
		readonly delays: readonly number[];
		advance(ms: number): void;
		setNow(value: number): void;
		fire(): void;
	};
}

describe('écran de veille — constantes de la référence', () => {
	// `jellyfin-web@6d967b1`, src/scripts/screensavermanager.js:15-18 :
	// `userSettings.screensaverTime() * 1000`, défaut 180 s
	// (src/scripts/settings/userSettings.js:496).
	it('délai = screensaverTime en secondes, 180 s par défaut', () => {
		expect(REFERENCE_SCREENSAVER_TIME_SECONDS).toBe(180);
		expect(screensaverDelayMs(undefined)).toBe(180_000);
		expect(screensaverDelayMs(null)).toBe(180_000);
		expect(screensaverDelayMs(0)).toBe(180_000);
		expect(screensaverDelayMs(45)).toBe(45_000);
	});

	// `screensavermanager.js:141` : `setInterval(onInterval, 5000)`.
	it('poll toutes les 5 s et jamais de délai invalide', () => {
		expect(SCREENSAVER_POLL_MS).toBe(5000);
		expect(screensaverDelayMs(-5)).toBe(180_000);
	});
});

describe('écran de veille — choix du plugin', () => {
	// `getScreensaverPlugin` (screensavermanager.js:42-62) : défaut backdrop
	// connecté, logo sinon ; une préférence inconnue n’active rien.
	it('suit la préférence, avec le défaut de la référence', () => {
		expect(pickScreensaverPlugin(null, true)).toBe('backdrop');
		expect(pickScreensaverPlugin(undefined, true)).toBe('backdrop');
		expect(pickScreensaverPlugin('', true)).toBe('backdrop');
		expect(pickScreensaverPlugin(null, false)).toBe('logo');
		expect(pickScreensaverPlugin('backdropscreensaver', false)).toBe('backdrop');
		expect(pickScreensaverPlugin('logoscreensaver', true)).toBe('logo');
		expect(pickScreensaverPlugin('none', true)).toBeNull();
		expect(pickScreensaverPlugin('other', true)).toBeNull();
	});
});

describe('écran de veille — décision', () => {
	const base = {
		now: 0,
		lastActivity: 0,
		lastFunctional: 0,
		delayMs: 180_000,
		videoPlaying: false,
		visible: false
	};

	it('attend le délai complet d’inactivité', () => {
		expect(shouldShowScreensaver({ ...base, now: 179_999 })).toBe(false);
		expect(shouldShowScreensaver({ ...base, now: 180_000 })).toBe(true);
	});

	it('ne s’affiche pas pendant une lecture vidéo active', () => {
		expect(shouldShowScreensaver({ ...base, now: 500_000, videoPlaying: true })).toBe(false);
	});

	it('ne s’affiche pas si un événement fonctionnel est récent', () => {
		expect(
			shouldShowScreensaver({ ...base, now: 500_000, lastFunctional: 400_000 })
		).toBe(false);
	});

	it('ne se relance pas quand il est déjà visible', () => {
		expect(shouldShowScreensaver({ ...base, now: 500_000, visible: true })).toBe(false);
	});
});

describe('écran de veille — contrôleur', () => {
	function controllerWith(overrides: {
		delayMs?: () => number;
		plugin?: () => 'backdrop' | 'logo' | null;
		videoPlaying?: () => boolean;
	} = {}) {
		const scheduler = manualScheduler();
		const controller = new ScreensaverController({
			delayMs: overrides.delayMs ?? (() => 180_000),
			plugin: overrides.plugin ?? (() => 'backdrop'),
			videoPlaying: overrides.videoPlaying ?? (() => false),
			scheduler
		});
		return { scheduler, controller };
	}

	it('s’affiche au premier poll après le délai, pas avant', () => {
		const { scheduler, controller } = controllerWith();
		const stop = controller.start();

		expect(scheduler.delays).toEqual([SCREENSAVER_POLL_MS]);
		scheduler.advance(179_000);
		scheduler.fire();
		expect(controller.visible).toBe(false);

		scheduler.advance(1_000);
		scheduler.fire();
		expect(controller.visible).toBe(true);
		expect(controller.variant).toBe('backdrop');

		stop();
	});

	it('se réveille à la moindre entrée et réarme le délai complet', () => {
		const { scheduler, controller } = controllerWith();
		const stop = controller.start();

		scheduler.advance(180_000);
		scheduler.fire();
		expect(controller.visible).toBe(true);

		controller.noteActivity();
		expect(controller.visible).toBe(false);

		scheduler.advance(179_999);
		scheduler.fire();
		expect(controller.visible).toBe(false);

		scheduler.advance(1);
		scheduler.fire();
		expect(controller.visible).toBe(true);

		stop();
	});

	it('ne s’affiche jamais pendant une lecture vidéo active', () => {
		let playing = true;
		const { scheduler, controller } = controllerWith({ videoPlaying: () => playing });
		const stop = controller.start();

		scheduler.advance(3_600_000);
		scheduler.fire();
		expect(controller.visible).toBe(false);

		// La lecture s’arrête : le délai fonctionnel repart de zéro, comme
		// `lastFunctionalEvent` sur `playbackstop` (screensavermanager.js:35-40).
		playing = false;
		scheduler.fire();
		expect(controller.visible).toBe(false);

		scheduler.advance(180_000);
		scheduler.fire();
		expect(controller.visible).toBe(true);

		stop();
	});

	it('ne s’affiche pas si aucun plugin n’est configuré', () => {
		const { scheduler, controller } = controllerWith({ plugin: () => null });
		const stop = controller.start();

		scheduler.advance(180_000);
		scheduler.fire();
		expect(controller.visible).toBe(false);

		stop();
	});

	it('ne laisse aucun timer après le démontage', () => {
		const { scheduler, controller } = controllerWith();
		const stop = controller.start();
		expect(scheduler.pending).toBe(1);

		stop();
		expect(scheduler.pending).toBe(0);

		controller.dispose();
		expect(scheduler.pending).toBe(0);
	});
});

describe('écran de veille — diaporama backdrop', () => {
	it('ne garde que les items avec backdrop et construit les URL', () => {
		const slides = backdropSlides(
			[
				{
					Id: 'item-1',
					Name: 'The Matrix',
					BackdropImageTags: ['tag-1']
				},
				{ Id: 'item-2', Name: 'Sans image', BackdropImageTags: [] },
				{
					Id: 'item-3',
					Name: 'Severance',
					BackdropImageTags: ['tag-3'],
					ParentBackdropItemId: 'parent-3',
					ParentBackdropImageTags: ['parent-tag']
				}
			],
			'https://jellyfin.example',
			'token',
			{ width: 1920, height: 1080 }
		);

		expect(slides).toHaveLength(2);
		expect(slides[0]).toEqual({
			id: 'item-1',
			title: 'The Matrix',
			url: expect.stringContaining('/Items/item-1/Images/Backdrop')
		});
		expect(slides[0]?.url).toContain('fillWidth=1920');
		expect(slides[0]?.url).not.toContain('api_key=');
		expect(slides[0]?.url).toContain('tag=');
		expect(slides[1]?.url).toContain('/Items/item-3/Images/Backdrop');
	});
});
