import { describe, expect, it } from 'bun:test';
import { DEMO_USER_ID, itemsResponse } from '../fixtures/api';
import MediaShelf from '../fixtures/MediaShelf.svelte';
import { makeItem } from '../factories';
import { JELLYFIN_ORIGIN, jellyfinHandlers, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const ITEMS_URL = `${JELLYFIN_ORIGIN}/Users/${DEMO_USER_ID}/Items`;

describe('composant consommant l’API via MSW', () => {
	it('rend les items servis par le handler par défaut', async () => {
		const view = await renderWithProviders(MediaShelf, {
			props: { url: ITEMS_URL },
			providers: { theme: 'light' }
		});

		expect(document.documentElement.dataset.theme).toBe('light');

		const rendered = await view.findAllByTestId('shelf-item');
		expect(rendered.map((node) => node.textContent)).toEqual(
			(itemsResponse.Items ?? []).map((item) => item.Name)
		);
		expect(view.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('accepte un handler déclaratif local, sans fuite vers le test suivant', async () => {
		server.use(
			jellyfinHandlers.items({
				Items: [makeItem({ Name: 'Seul film', Id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })],
				TotalRecordCount: 1
			})
		);

		const view = await renderWithProviders(MediaShelf, { props: { url: ITEMS_URL } });

		const rendered = await view.findAllByTestId('shelf-item');
		expect(rendered.map((node) => node.textContent)).toEqual(['Seul film']);
	});

	it('applique les hooks de providers typés avant le rendu', async () => {
		const installed: string[] = [];

		await renderWithProviders(MediaShelf, {
			props: { url: ITEMS_URL },
			providers: {
				beforeRender: [
					() => {
						installed.push('router');
					},
					async () => {
						await Promise.resolve();
						installed.push('i18n');
					}
				]
			}
		});

		expect(installed).toEqual(['router', 'i18n']);
	});
});
