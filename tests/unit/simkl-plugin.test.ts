import { afterEach, describe, expect, it } from 'bun:test';
import { waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { builtinPlugins } from '../../src/lib/plugins/index.js';
import { resetPlugins, setPluginConfig } from '../../src/lib/plugins/runtime.svelte.js';
import { queueKey, sessionKey } from '../../src/lib/plugins/simkl/model.js';
import SimklPending from '../../src/lib/plugins/simkl/SimklPending.svelte';
import SimklSettings from '../../src/lib/plugins/simkl/SimklSettings.svelte';
import { makeItem } from '../factories';
import { setupJellyfinApi, server } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const movie = makeItem({
	Id: 'movie-1',
	Name: 'Dune',
	Type: 'Movie',
	MediaType: 'Video',
	ProviderIds: { Tmdb: '603' }
});

afterEach(() => {
	resetPlugins();
	localStorage.clear();
});

function configure(clientId: string, plugins: string[] = ['simkl']): void {
	setPluginConfig({ sveltefin: { plugins, simkl: { clientId } } }, builtinPlugins);
}

describe('plugin simkl — activation', () => {
	it('sans clientId : aucune requête, aucun rendu', async () => {
		configure('');
		let calls = 0;
		server.use(
			http.post('https://api.simkl.com/oauth2/device', () => {
				calls += 1;
				return HttpResponse.json({});
			})
		);

		const view = await renderWithProviders(SimklPending, {
			props: { item: movie, client: null, userId: 'user-1' }
		});

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toBe(0);
		expect(view.queryByTestId('simkl-code')).toBeNull();
		expect(view.queryByTestId('simkl-pending')).toBeNull();
	});

	it('sans l’id simkl dans sveltefin.plugins, le registre ne monte pas le plugin', () => {
		const state = setPluginConfig(
			{ sveltefin: { plugins: ['rating'], simkl: { clientId: 'client-123' } } },
			builtinPlugins
		);

		expect(state.plugins.map((plugin) => plugin.id)).toEqual(['rating']);
	});

	it('avec clientId : démarre le device flow et affiche le code', async () => {
		configure('client-123');
		let calls = 0;
		server.use(
			http.post('https://api.simkl.com/oauth2/device', () => {
				calls += 1;
				return HttpResponse.json({
					device_code: 'DEVICE_CODE',
					user_code: 'BDWP-HQPK',
					verification_uri: 'https://simkl.com/pin',
					verification_uri_complete: 'https://simkl.com/pin?user_code=BDWP-HQPK',
					expires_in: 900,
					interval: 3600
				});
			})
		);

		const view = await renderWithProviders(SimklSettings, {
			props: { userId: 'user-1' }
		});

		// La connexion est un geste explicite : le code ne démarre pas au montage.
		await view.getByTestId('simkl-connect').click();
		const code = await view.findByTestId('simkl-code');
		expect(code.textContent).toContain('BDWP-HQPK');
		expect(calls).toBe(1);
		const link = code.querySelector('a');
		expect(link).not.toBeNull();
		expect(link?.getAttribute('href')).toBe('https://simkl.com/pin?user_code=BDWP-HQPK');
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
	});

	it('refuse un lien de vérification hors https/simkl.com et l’affiche en texte brut', async () => {
		configure('client-123');
		server.use(
			http.post('https://api.simkl.com/oauth2/device', () =>
				HttpResponse.json({
					device_code: 'DEVICE_CODE',
					user_code: 'BDWP-HQPK',
					verification_uri: 'https://simkl.com/pin',
					verification_uri_complete: 'javascript:alert(1)',
					expires_in: 900,
					interval: 3600
				})
			)
		);

		const view = await renderWithProviders(SimklSettings, {
			props: { userId: 'user-1' }
		});

		await view.getByTestId('simkl-connect').click();
		const code = await view.findByTestId('simkl-code');
		expect(code.querySelector('a')).toBeNull();
		expect(code.textContent).toContain('javascript:alert(1)');
	});

	it('refuse un lien https sur un domaine autre que simkl.com', async () => {
		configure('client-123');
		server.use(
			http.post('https://api.simkl.com/oauth2/device', () =>
				HttpResponse.json({
					device_code: 'DEVICE_CODE',
					user_code: 'BDWP-HQPK',
					verification_uri: 'https://simkl.com/pin',
					verification_uri_complete: 'https://evil.example/pin?user_code=BDWP-HQPK',
					expires_in: 900,
					interval: 3600
				})
			)
		);

		const view = await renderWithProviders(SimklSettings, {
			props: { userId: 'user-1' }
		});

		await view.getByTestId('simkl-connect').click();
		const code = await view.findByTestId('simkl-code');
		expect(code.querySelector('a')).toBeNull();
		expect(code.textContent).toContain('https://evil.example/pin?user_code=BDWP-HQPK');
	});

	it('une note en échec affiche « Simkl : en attente »', async () => {
		configure('client-123');
		localStorage.setItem(
			sessionKey('user-1'),
			JSON.stringify({
				accessToken: 'token-abc',
				refreshToken: 'refresh-abc',
				expiresAt: 9_999_999_999_999
			})
		);
		localStorage.setItem(
			queueKey('user-1'),
			JSON.stringify([
				{ itemId: 'movie-1', kind: 'movies', idKey: 'tmdb', idValue: '603', rating: 8 }
			])
		);
		server.use(
			http.post('https://api.simkl.com/sync/ratings', () =>
				HttpResponse.json({ error: 'boom' }, { status: 429 })
			)
		);

		const view = await renderWithProviders(SimklPending, {
			props: { item: movie, client: null, userId: 'user-1' }
		});

		await waitFor(() => expect(view.getByTestId('simkl-pending')).toBeInTheDocument());
		expect(view.getByTestId('simkl-pending').textContent).toContain('Simkl : en attente');
	});
});
