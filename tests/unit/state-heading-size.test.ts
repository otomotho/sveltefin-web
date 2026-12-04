import { describe, expect, it } from 'bun:test';

import Empty from '#lib/ui/states/Empty.svelte';
import ErrorState from '#lib/ui/states/ErrorState.svelte';
import {
	stateHeadingFontSize,
	stateHeadingSize
} from '#lib/ui/states/heading-size.js';
import { renderWithProviders } from '../helpers/render';

describe('échelle des titres d’état', () => {
	it('mappe le niveau sémantique sur l’échelle typographique', () => {
		expect(stateHeadingSize(1)).toBe('24');
		expect(stateHeadingSize(2)).toBe('24');
		expect(stateHeadingSize(3)).toBe('16');
		expect(stateHeadingSize(4)).toBe('16');
		expect(stateHeadingSize(6)).toBe('16');
		expect(stateHeadingFontSize(3)).toBe('var(--font-size-16)');
	});

	it('rend un Empty de niveau 3 à l’échelle 16', async () => {
		const view = await renderWithProviders(Empty, {
			props: { title: 'Vide imbriqué', headingLevel: 3 }
		});

		const title = view.getByRole('heading', { level: 3, name: 'Vide imbriqué' });
		expect(title.style.fontSize).toBe('var(--font-size-16)');
	});

	it('garde un Empty de niveau 2 à l’échelle 24', async () => {
		const view = await renderWithProviders(Empty, {
			props: { title: 'Vide pleine page', headingLevel: 2 }
		});

		const title = view.getByRole('heading', { level: 2, name: 'Vide pleine page' });
		expect(title.style.fontSize).toBe('var(--font-size-24)');
	});

	it('aligne ErrorState imbriqué sur la même échelle sans toucher au titre de page', async () => {
		const nested = await renderWithProviders(ErrorState, {
			props: { message: 'Erreur de section', headingLevel: 3 }
		});
		expect(nested.getByRole('heading', { level: 3 }).getAttribute('data-size')).toBe('16');

		const page = await renderWithProviders(ErrorState, {
			props: { message: 'Erreur de page', headingLevel: 1 }
		});
		const pageTitle = page.getByRole('heading', { level: 1 });
		expect(pageTitle.getAttribute('data-size')).toBe('24');
		expect(pageTitle.classList.contains('page-title')).toBe(true);
	});
});
