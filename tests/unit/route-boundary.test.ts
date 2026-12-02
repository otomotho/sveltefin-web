import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it, spyOn } from 'bun:test';
import { tick } from 'svelte';

import BoundaryHarness from '../fixtures/BoundaryHarness.svelte';

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('RouteBoundary — une erreur d’écran n’emporte pas le shell', () => {
	it('capture une erreur de rendu et laisse le reste de la page en place', async () => {
		const consoleError = spyOn(console, 'error').mockImplementation(() => {});
		const view = render(BoundaryHarness, {});

		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Provoquer une erreur' }));
		await settle();

		const alert = view.getByRole('alert');
		expect(alert).toHaveTextContent('Une erreur est survenue');
		expect(alert).toHaveTextContent('Le contenu n’a pas pu être chargé.');
		expect(view.getByTestId('outer-header')).toBeInTheDocument();
		expect(alert.textContent).not.toContain('SECRET-TOKEN');
		expect(consoleError).not.toHaveBeenCalled();

		consoleError.mockRestore();
	});

	it('reprend l’écran avec le bouton Réessayer de la frontière', async () => {
		const view = render(BoundaryHarness, {});

		await fireEvent.click(view.getByRole('button', { name: 'Provoquer une erreur' }));
		await settle();
		expect(view.getByRole('alert')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		await settle();

		expect(view.queryByRole('alert')).not.toBeInTheDocument();
		expect(view.getByRole('button', { name: 'Provoquer une erreur' })).toBeInTheDocument();
	});
});
