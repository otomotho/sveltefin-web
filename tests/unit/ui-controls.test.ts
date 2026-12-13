import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/svelte';

import Button from '../../src/lib/ui/controls/Button.svelte';
import Icon from '../../src/lib/ui/controls/Icon.svelte';
import IconButton from '../../src/lib/ui/controls/IconButton.svelte';

describe('primitives de contrôle (HIG)', () => {
	it('Button : bouton par défaut, variantes en classes, action destructive distincte', async () => {
		const view = render(Button, { variant: 'danger' });
		const button = (await view.findByRole('button')) as HTMLButtonElement;

		expect(button.type).toBe('button');
		expect(button.classList.contains('btn--danger')).toBe(true);
		// Une action destructive ne doit jamais être l'action préférée.
		expect(button.classList.contains('btn--primary')).toBe(false);
	});

	it('Button : le chargement désactive et annonce l’état', async () => {
		const view = render(Button, { loading: true });
		const button = (await view.findByRole('button')) as HTMLButtonElement;

		expect(button.disabled).toBe(true);
		expect(button.getAttribute('aria-busy')).toBe('true');
	});

	it('Button : icône seule sans libellé n’a pas de nom accessible', async () => {
		const view = render(Button, { icon: 'play', iconOnly: true });
		const button = (await view.findByRole('button')) as HTMLButtonElement;

		expect(button.getAttribute('aria-label')).toBeNull();
	});

	it('IconButton : le libellé devient le nom accessible, l’icône reste décorative', async () => {
		const view = render(IconButton, { name: 'play', label: 'Lire le film' });
		const button = (await view.findByRole('button', { name: 'Lire le film' })) as HTMLButtonElement;

		expect(button.classList.contains('btn--icon')).toBe(true);
		expect(button.getAttribute('aria-label')).toBe('Lire le film');
		// Pas de texte visible : le nom vient de `aria-label`.
		expect(button.textContent?.trim()).toBe('');
		const svg = button.querySelector('svg');
		expect(svg?.getAttribute('aria-hidden')).toBe('true');
	});

	it('Icon : décorative par défaut, image nommée quand un libellé est fourni', async () => {
		const decorative = render(Icon, { name: 'play' });
		const svg = decorative.container.querySelector('svg');
		expect(svg?.getAttribute('aria-hidden')).toBe('true');
		expect(svg?.getAttribute('role')).toBeNull();

		const named = render(Icon, { name: 'play', label: 'Lecture' });
		const namedSvg = named.container.querySelector('svg');
		expect(namedSvg?.getAttribute('role')).toBe('img');
		expect(namedSvg?.getAttribute('aria-label')).toBe('Lecture');
		expect(namedSvg?.getAttribute('aria-hidden')).toBeNull();
	});

	it('Icon : taille demandée et tracé unique du jeu fermé', async () => {
		const view = render(Icon, { name: 'play', size: 24 });
		const svg = view.container.querySelector('svg');

		expect(svg?.getAttribute('width')).toBe('24');
		expect(svg?.getAttribute('height')).toBe('24');
		expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
		expect(svg?.querySelector('path')?.getAttribute('d')).toBeTruthy();
	});
});
