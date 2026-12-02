import { describe, expect, it } from 'bun:test';

import HomePage from '../../src/lib/home/HomePage.svelte';
import { renderWithProviders } from '../helpers/render';

// La route `/` rend le routeur puis l'écran d'accueil. Sans session ni client,
// l'écran expose son conteneur et son titre accessible, et attend la connexion :
// c'est le shell (`ConnectionRequired`) qui décide de l'écran affiché.
describe('page d’accueil', () => {
	it('expose un titre principal accessible et un conteneur stable', async () => {
		const view = await renderWithProviders(HomePage);

		expect(view.getByTestId('home-page')).toBeInTheDocument();
		expect(view.getByRole('heading', { level: 1, name: 'Accueil' })).toBeInTheDocument();
		expect(document.body.textContent?.toLowerCase()).not.toContain('lorem ipsum');
	});
});
