import { describe, expect, it } from 'bun:test';

import {
	GLOBAL_KEY_BINDINGS,
	PLAYER_KEY_BINDINGS,
	isEditableTarget,
	resolveInputAction,
	type InputAction
} from '#lib/input/index.js';

function key(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
	return new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
}

function element(tag: string): HTMLElement {
	return document.createElement(tag);
}

describe('mapping clavier — portée globale', () => {
	const expected: Array<[string, InputAction]> = [
		['ArrowUp', 'up'],
		['ArrowDown', 'down'],
		['ArrowLeft', 'left'],
		['ArrowRight', 'right'],
		['Enter', 'select'],
		['Escape', 'back'],
		['BrowserBack', 'back'],
		['MediaPlay', 'play'],
		['MediaPause', 'pause'],
		['MediaPlayPause', 'playpause'],
		['MediaStop', 'stop'],
		['MediaRewind', 'seekbackward'],
		['MediaFastForward', 'seekforward'],
		['MediaTrackPrevious', 'previoustrack'],
		['MediaTrackNext', 'nexttrack'],
		['AudioVolumeUp', 'volumeup'],
		['AudioVolumeDown', 'volumedown'],
		['AudioVolumeMute', 'togglemute'],
		['BrowserHome', 'home'],
		['Find', 'search']
	];

	it('mappe au moins 15 touches de la référence', () => {
		expect(expected.length).toBeGreaterThanOrEqual(15);
		expect(Object.keys(GLOBAL_KEY_BINDINGS).length).toBeGreaterThanOrEqual(15);

		for (const [code, action] of expected) {
			expect(resolveInputAction(key({ code }), 'global'), code).toBe(action);
		}
	});

	it('retombe sur `key` quand `code` est absent (media keys des navigateurs TV)', () => {
		expect(resolveInputAction(key({ code: '', key: 'MediaPlayPause' }), 'global')).toBe(
			'playpause'
		);
		expect(resolveInputAction(key({ code: '', key: 'AudioVolumeUp' }), 'global')).toBe('volumeup');
	});

	it('ignore les touches modifiées et les touches inconnues', () => {
		for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey'] as const) {
			expect(
				resolveInputAction(key({ code: 'ArrowDown', [modifier]: true }), 'global'),
				modifier
			).toBeNull();
		}

		expect(resolveInputAction(key({ code: 'KeyQ' }), 'global')).toBeNull();
	});
});

describe('mapping clavier — portée lecteur', () => {
	it('remplace les flèches par seek et volume dans le lecteur', () => {
		expect(resolveInputAction(key({ code: 'ArrowLeft' }), 'player')).toBe('seekbackward');
		expect(resolveInputAction(key({ code: 'ArrowRight' }), 'player')).toBe('seekforward');
		expect(resolveInputAction(key({ code: 'ArrowUp' }), 'player')).toBe('volumeup');
		expect(resolveInputAction(key({ code: 'ArrowDown' }), 'player')).toBe('volumedown');
	});

	it('mappe les raccourcis du lecteur de la référence', () => {
		expect(Object.keys(PLAYER_KEY_BINDINGS).length).toBeGreaterThanOrEqual(5);

		expect(resolveInputAction(key({ code: 'Space', key: ' ' }), 'player')).toBe('playpause');
		expect(resolveInputAction(key({ code: 'KeyK' }), 'player')).toBe('playpause');
		expect(resolveInputAction(key({ code: 'KeyJ' }), 'player')).toBe('seekbackward');
		expect(resolveInputAction(key({ code: 'KeyL' }), 'player')).toBe('seekforward');
		expect(resolveInputAction(key({ code: 'KeyF' }), 'player')).toBe('fullscreen');
		expect(resolveInputAction(key({ code: 'KeyM' }), 'player')).toBe('togglemute');
	});

	it('conserve les touches globales non surchargées', () => {
		expect(resolveInputAction(key({ code: 'Escape' }), 'player')).toBe('back');
		expect(resolveInputAction(key({ code: 'Enter' }), 'player')).toBe('select');
	});
});

describe('télécommandes TV — keyCode legacy', () => {
	it('mappe keyCode 19 sur pause, sans `code` ni `key`', () => {
		// LG webOS 6 envoie un `code` vide ; Samsung Tizen 4/5 un `code` invalide.
		// La référence (`keyboardNavigation.js@4be956d`) lit `keyCode` en premier.
		expect(resolveInputAction(key({ keyCode: 19 }), 'global')).toBe('pause');
	});

	it('garde le keyCode prioritaire sur `code` et `key` (ordre de la référence)', () => {
		expect(resolveInputAction(key({ keyCode: 19, code: 'MediaPlay', key: 'MediaPlay' }), 'global')).toBe(
			'pause'
		);
	});

	it('applique les surcharges du lecteur aux keyCode legacy', () => {
		expect(resolveInputAction(key({ keyCode: 37 }), 'player')).toBe('seekbackward');
		expect(resolveInputAction(key({ keyCode: 39 }), 'player')).toBe('seekforward');
		expect(resolveInputAction(key({ keyCode: 38 }), 'player')).toBe('volumeup');
		expect(resolveInputAction(key({ keyCode: 40 }), 'player')).toBe('volumedown');
	});

	it('couvre les keyCode des télécommandes Tizen/webOS de la référence', () => {
		const expected: Array<[number, InputAction]> = [
			[461, 'back'], // Back (webOS)
			[10009, 'back'], // Back (Tizen)
			[412, 'seekbackward'], // MediaRewind
			[413, 'stop'], // MediaStop
			[415, 'play'], // MediaPlay
			[417, 'seekforward'], // MediaFastForward
			[10232, 'previoustrack'], // MediaTrackPrevious
			[10233, 'nexttrack'], // MediaTrackNext
			[10252, 'playpause'] // MediaPlayPause
		];

		for (const [keyCode, action] of expected) {
			expect(resolveInputAction(key({ keyCode }), 'global'), String(keyCode)).toBe(action);
		}
	});

	it('couvre les keyCode gamepad de la référence', () => {
		expect(resolveInputAction(key({ keyCode: 195 }), 'global')).toBe('select'); // GamepadA
		expect(resolveInputAction(key({ keyCode: 196 }), 'global')).toBe('back'); // GamepadB → Escape
		expect(resolveInputAction(key({ keyCode: 138 }), 'global')).toBe('up'); // NavigationUp
		expect(resolveInputAction(key({ keyCode: 206 }), 'global')).toBe('right'); // GamepadDPadRight
	});

	it('conserve `code` et `key` quand le keyCode est inconnu', () => {
		expect(resolveInputAction(key({ keyCode: 0, code: 'MediaPlay' }), 'global')).toBe('play');
		expect(resolveInputAction(key({ keyCode: 0, code: '', key: 'MediaPlayPause' }), 'global')).toBe(
			'playpause'
		);
	});

	it('ne livre rien pour un keyCode absent de la référence', () => {
		expect(resolveInputAction(key({ keyCode: 42 }), 'global')).toBeNull();
	});
});

describe('isEditableTarget', () => {
	it('reconnaît input, textarea, select et contenteditable', () => {
		expect(isEditableTarget(element('input'))).toBe(true);
		expect(isEditableTarget(element('textarea'))).toBe(true);
		expect(isEditableTarget(element('select'))).toBe(true);

		const editable = element('div');
		editable.setAttribute('contenteditable', 'true');
		expect(isEditableTarget(editable)).toBe(true);

		const child = element('span');
		editable.appendChild(child);
		expect(isEditableTarget(child)).toBe(true);
	});

	it('ne bloque pas les contrôles non textuels', () => {
		expect(isEditableTarget(element('button'))).toBe(false);
		expect(isEditableTarget(element('div'))).toBe(false);
		expect(isEditableTarget(null)).toBe(false);

		const readonly = element('div');
		readonly.setAttribute('contenteditable', 'false');
		expect(isEditableTarget(readonly)).toBe(false);
	});
});
