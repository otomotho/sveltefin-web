import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import AsyncScreenHarness from '../fixtures/AsyncScreenHarness.svelte';

async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('écran asynchrone — chargement, erreur API, vide et reprise', () => {
	it('affiche le squelette pendant le chargement', () => {
		const view = render(AsyncScreenHarness, {
			props: { load: () => new Promise<string[]>(() => {}) }
		});

		expect(view.getByRole('status')).toHaveAccessibleName('Chargement des films');
		expect(view.container.querySelectorAll('[data-skeleton="card"]').length).toBeGreaterThan(0);
	});

	it('passe d’une API en échec à l’état d’erreur, puis reprend au réessai', async () => {
		let attempts = 0;
		const view = render(AsyncScreenHarness, {
			props: {
				load: async () => {
					attempts += 1;
					if (attempts === 1) throw { kind: 'network' };
					return [];
				}
			}
		});

		await settle();
		expect(view.getByRole('alert')).toHaveTextContent('Une erreur est survenue');
		expect(view.getByRole('alert')).toHaveTextContent('Le serveur est injoignable');

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		await settle();

		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		expect(view.getByRole('heading', { level: 1, name: 'Aucun film' })).toBeInTheDocument();
		expect(attempts).toBe(2);
	});

	it('affiche l’état vide sur une réponse vide sans erreur', async () => {
		const view = render(AsyncScreenHarness, { props: { load: async () => [] } });

		await settle();

		expect(view.getByRole('heading', { level: 1, name: 'Aucun film' })).toBeInTheDocument();
		expect(
			view.getByText('Votre médiathèque ne contient encore aucun film.')
		).toBeInTheDocument();
		expect(view.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
	});

	it('affiche les données quand la réponse est non vide', async () => {
		const view = render(AsyncScreenHarness, {
			props: { load: async () => ['Film A', 'Film B'] }
		});

		await settle();

		expect(view.getByTestId('loaded-items').textContent).toContain('Film A');
		expect(view.getByTestId('loaded-items').textContent).toContain('Film B');
	});
});
