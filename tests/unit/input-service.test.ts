import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import { createInputService, type InputActionEvent, type InputService } from '#lib/input/index.js';

let service: InputService;
let stop: (() => void) | null = null;

beforeEach(() => {
	service = createInputService({ mediaSession: null });
	stop = service.start();
});

afterEach(() => {
	stop?.();
	stop = null;
});

function press(init: KeyboardEventInit, target: EventTarget = window): KeyboardEvent {
	const event = new KeyboardEvent('keydown', {
		bubbles: true,
		cancelable: true,
		...init
	});
	target.dispatchEvent(event);
	return event;
}

function field(tag: 'input' | 'textarea' | 'select' | 'div'): HTMLElement {
	const element = document.createElement(tag);
	if (tag === 'div') element.setAttribute('contenteditable', 'true');
	document.body.appendChild(element);
	return element;
}

/** Handler typé : consomme (ou rend la main) une action. */
function handlerMock(result?: boolean) {
	return mock((event: InputActionEvent) => {
		void event;
		return result;
	});
}

describe('InputService — distribution des actions', () => {
	it('livre une touche mappée à la portée route et consomme l’événement', () => {
		const handler = handlerMock();
		service.register('route', handler);

		const event = press({ code: 'ArrowDown', key: 'ArrowDown' });

		expect(handler).toHaveBeenCalledTimes(1);
		expect(handler.mock.calls[0]?.[0].action).toBe('down');
		expect(handler.mock.calls[0]?.[0].source).toBe('keyboard');
		expect(event.defaultPrevented).toBe(true);
	});

	it('ignore les combinaisons avec modificateur', () => {
		const handler = mock(() => {});
		service.register('route', handler);

		const event = press({ code: 'ArrowDown', key: 'ArrowDown', ctrlKey: true });

		expect(handler).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it('ne prévient pas le comportement natif sans handler', () => {
		const event = press({ code: 'ArrowUp', key: 'ArrowUp' });

		expect(event.defaultPrevented).toBe(false);
	});

	it('n’intercepte aucune touche dans un champ texte', () => {
		const handler = mock(() => {});
		service.register('route', handler);

		for (const tag of ['input', 'textarea', 'select', 'div'] as const) {
			const element = field(tag);
			for (const init of [
				{ code: 'ArrowDown', key: 'ArrowDown' },
				{ code: 'Enter', key: 'Enter' },
				{ code: 'KeyF', key: 'f' }
			]) {
				const event = press(init, element);
				expect(event.defaultPrevented, `${tag} ${init.code}`).toBe(false);
			}
			expect(handler, tag).not.toHaveBeenCalled();
			element.remove();
		}
	});

	it('laisse Échap fermer même quand le focus est dans un champ', () => {
		const handler = handlerMock();
		service.register('route', handler);
		const input = field('input');

		const event = press({ code: 'Escape', key: 'Escape' }, input);

		expect(handler).toHaveBeenCalledTimes(1);
		expect(handler.mock.calls[0]?.[0].action).toBe('back');
		expect(event.defaultPrevented).toBe(true);
		input.remove();
	});

	it('priorise la portée lecteur sur la portée route', () => {
		const player = handlerMock(true);
		const route = handlerMock();
		service.register('route', route);
		service.register('player', player);

		press({ code: 'Space', key: ' ' });

		expect(player).toHaveBeenCalledTimes(1);
		expect(player.mock.calls[0]?.[0].action).toBe('playpause');
		expect(route).not.toHaveBeenCalled();
	});

	it('retombe sur la portée route quand le lecteur rend la main', () => {
		const player = handlerMock(false);
		const route = handlerMock();
		service.register('route', route);
		service.register('player', player);

		press({ code: 'ArrowLeft', key: 'ArrowLeft' });

		expect(player).toHaveBeenCalledTimes(1);
		expect(player.mock.calls[0]?.[0].action).toBe('seekbackward');
		expect(route).toHaveBeenCalledTimes(1);
		expect(route.mock.calls[0]?.[0].action).toBe('seekbackward');
	});

	it('accepte un dispatch externe (télécommande, gamepad)', () => {
		const handler = handlerMock();
		service.register('route', handler);

		expect(service.dispatch('playpause')).toBe(true);
		expect(handler).toHaveBeenCalledTimes(1);
		expect(handler.mock.calls[0]?.[0].source).toBe('external');
	});
});

describe('InputService — cycle de vie des handlers', () => {
	it('retire le handler au démontage', () => {
		const handler = mock(() => {});
		const dispose = service.register('route', handler);

		dispose();
		const event = press({ code: 'ArrowDown', key: 'ArrowDown' });

		expect(handler).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it('déduplique un même handler enregistré deux fois', () => {
		const handler = mock(() => {});
		const first = service.register('route', handler);
		const second = service.register('route', handler);

		press({ code: 'ArrowDown', key: 'ArrowDown' });
		expect(handler).toHaveBeenCalledTimes(1);

		first();
		press({ code: 'ArrowDown', key: 'ArrowDown' });
		expect(handler).toHaveBeenCalledTimes(2);

		second();
		press({ code: 'ArrowDown', key: 'ArrowDown' });
		expect(handler).toHaveBeenCalledTimes(2);
	});

	it('ne laisse aucun handler actif après navigation (mount/unmount répétés)', () => {
		const handler = mock(() => {});

		for (let navigation = 0; navigation < 3; navigation += 1) {
			const dispose = service.register('route', handler);
			dispose();
		}

		press({ code: 'ArrowDown', key: 'ArrowDown' });
		expect(handler).not.toHaveBeenCalled();

		const dispose = service.register('route', handler);
		press({ code: 'ArrowDown', key: 'ArrowDown' });
		expect(handler).toHaveBeenCalledTimes(1);
		dispose();
	});
});

describe('InputService — mode d’entrée', () => {
	it('réutilise la détection de layout et expose inputMode', () => {
		service.refreshInputMode(390, '');
		expect(service.inputMode).toBe('mobile');

		service.refreshInputMode(1024, '');
		expect(service.inputMode).toBe('desktop');

		service.refreshInputMode(1920, '');
		expect(service.inputMode).toBe('tv');

		service.refreshInputMode(390, 'Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) tv');
		expect(service.inputMode).toBe('tv');
	});
});
