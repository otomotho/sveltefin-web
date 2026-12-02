import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

let container: HTMLElement;
let buttons: HTMLButtonElement[];

function tabEvent(shiftKey = false): KeyboardEvent {
	return new KeyboardEvent('keydown', {
		key: 'Tab',
		shiftKey,
		bubbles: true,
		cancelable: true
	});
}

beforeEach(() => {
	container = document.createElement('div');
	document.body.appendChild(container);

	buttons = [0, 1, 2].map((index) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = `Bouton ${index}`;
		container.appendChild(button);
		return button;
	});

	const disabled = document.createElement('button');
	disabled.type = 'button';
	disabled.disabled = true;
	disabled.textContent = 'Désactivé';
	container.appendChild(disabled);

	const skipped = document.createElement('button');
	skipped.type = 'button';
	skipped.tabIndex = -1;
	skipped.textContent = 'Hors tabulation';
	container.appendChild(skipped);
});

afterEach(() => {
	container.remove();
});

describe('getFocusableElements', () => {
	it('liste les éléments tabulables, dans l’ordre du DOM', () => {
		expect(getFocusableElements(container)).toEqual(buttons);
	});

	it('ignore les éléments hors tabulation ou masqués', () => {
		const hidden = document.createElement('button');
		hidden.type = 'button';
		hidden.hidden = true;
		container.appendChild(hidden);

		expect(getFocusableElements(container)).toEqual(buttons);
	});
});

describe('trapTabKey', () => {
	it('ramène au premier élément après le dernier', () => {
		buttons[2].focus();
		const event = tabEvent();

		expect(trapTabKey(container, event)).toBe(true);
		expect(event.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(buttons[0]);
	});

	it('ramène au dernier élément avant le premier (Maj+Tab)', () => {
		buttons[0].focus();
		const event = tabEvent(true);

		expect(trapTabKey(container, event)).toBe(true);
		expect(document.activeElement).toBe(buttons[2]);
	});

	it('ramène dans le piège quand le focus est sorti', () => {
		document.body.focus();
		const event = tabEvent();

		expect(trapTabKey(container, event)).toBe(true);
		expect(document.activeElement).toBe(buttons[0]);
	});

	it('laisse passer les autres touches et les tabulations internes', () => {
		buttons[0].focus();
		const tab = tabEvent();
		expect(trapTabKey(container, tab)).toBe(false);
		expect(tab.defaultPrevented).toBe(false);

		const letter = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
		expect(trapTabKey(container, letter)).toBe(false);
	});
});
