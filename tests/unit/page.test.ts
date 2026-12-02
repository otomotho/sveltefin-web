import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import Page from '../../src/routes/+page.svelte';
import { THEME_STORAGE_KEY } from '#lib/theme.js';

describe('page d’accueil placeholder', () => {
	it('rend un titre principal et un contenu réel, sans lorem ipsum', () => {
		render(Page);

		expect(
			screen.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
		).toBeInTheDocument();
		expect(screen.getByText(/M0 — Fondations/i)).toBeInTheDocument();
		expect(document.body.textContent?.toLowerCase()).not.toContain('lorem ipsum');
	});

	it('présente les trois piliers du squelette', () => {
		render(Page);

		const cards = screen.getAllByRole('article');
		expect(cards).toHaveLength(3);
		expect(cards.map((card) => card.querySelector('h2')?.textContent)).toEqual([
			'Build statique',
			'Tokens de design',
			'Portes opérationnelles'
		]);
	});

	it('affiche la stack et l’état du projet', () => {
		render(Page);

		expect(screen.getByText(/SvelteKit 3\.4\.1/)).toBeInTheDocument();
		expect(screen.getByText(/Svelte 5/)).toBeInTheDocument();
		expect(screen.getByText(/Vite 8/)).toBeInTheDocument();
	});

	it('bascule de thème au clic et persiste le choix', async () => {
		render(Page);

		const toggle = screen.getByRole('button', { name: /thème/i });
		expect(document.documentElement.dataset.theme).toBe('dark');

		await fireEvent.click(toggle);

		expect(document.documentElement.dataset.theme).toBe('light');
		expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
		expect(toggle).toHaveAccessibleName(/thème sombre/i);
	});

	it('expose un point de focus clavier sur le bouton de thème', async () => {
		render(Page);

		const toggle = screen.getByRole('button', { name: /thème/i });
		toggle.focus();

		expect(toggle).toHaveFocus();
	});
});
