import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import Page from '../../src/routes/+page.svelte';

describe('page d’accueil placeholder', () => {
	it('rend un titre principal et un contenu réel, sans lorem ipsum', () => {
		const view = render(Page);

		expect(
			view.getByRole('heading', { level: 1, name: /squelette prêt pour la parité/i })
		).toBeInTheDocument();
		expect(view.getByText(/M0 — Fondations/i)).toBeInTheDocument();
		expect(document.body.textContent?.toLowerCase()).not.toContain('lorem ipsum');
	});

	it('présente les trois piliers du squelette', () => {
		const view = render(Page);

		const cards = view.getAllByRole('article');
		expect(cards).toHaveLength(3);
		expect(cards.map((card) => card.querySelector('h2')?.textContent)).toEqual([
			'Build statique',
			'Tokens de design',
			'Portes opérationnelles'
		]);
	});

	it('affiche la stack et l’état du projet', () => {
		const view = render(Page);

		expect(view.getByText(/SvelteKit 3\.4\.1/)).toBeInTheDocument();
		expect(view.getByText(/Svelte 5/)).toBeInTheDocument();
		expect(view.getByText(/Vite 8/)).toBeInTheDocument();
	});
});
