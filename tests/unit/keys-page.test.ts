import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type AuthenticationInfo,
	type AuthenticationInfoQueryResult
} from '../../src/lib/api/index.js';
import KeysPage from '../../src/lib/dashboard/keys/KeysPage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const CREATED_SECRET = '0123456789abcdef0123456789abcdef';

function resolution(hash = '#/dashboard/keys'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'keys-page-token',
		deviceInfo: { id: 'keys-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function key(overrides: Partial<AuthenticationInfo> = {}): AuthenticationInfo {
	return {
		Id: 0,
		AccessToken: 'token-a',
		AppName: 'Salon',
		DateCreated: '2026-12-03T10:00:00.0000000Z',
		...overrides
	};
}

interface State {
	keys: AuthenticationInfo[];
	createApps: string[];
	revoked: string[];
	getStatus?: number;
}

function install(initial: AuthenticationInfo[] = [key()]): State {
	const state: State = { keys: [...initial], createApps: [], revoked: [] };

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Auth/Keys`, () => {
			if (state.getStatus) return new HttpResponse(null, { status: state.getStatus });
			const result: AuthenticationInfoQueryResult = {
				Items: state.keys.map((entry) => ({ ...entry })),
				TotalRecordCount: state.keys.length,
				StartIndex: 0
			};
			return HttpResponse.json(result);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Auth/Keys`, ({ request }) => {
			const app = new URL(request.url).searchParams.get('app') ?? '';
			state.createApps.push(app);
			state.keys = [
				...state.keys,
				key({
					AccessToken: CREATED_SECRET,
					AppName: app,
					DateCreated: '2026-12-03T11:00:00.0000000Z'
				})
			];
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, ({ params }) => {
			const token = String(params.key);
			state.revoked.push(token);
			state.keys = state.keys.filter((entry) => entry.AccessToken !== token);
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

async function renderKeys() {
	return renderWithProviders(KeysPage, {
		props: { client: createClient(), resolution: resolution() }
	});
}

function storageContains(secret: string): boolean {
	for (const storage of [window.localStorage, window.sessionStorage]) {
		for (let index = 0; index < storage.length; index += 1) {
			const value = storage.getItem(storage.key(index) ?? '');
			if (value?.includes(secret)) return true;
		}
	}
	return false;
}

beforeEach(() => {
	window.localStorage.clear();
	window.sessionStorage.clear();
});

afterEach(() => {
	window.localStorage.clear();
	window.sessionStorage.clear();
});

describe('page des clés API', () => {
	it('liste les clés avec nom et date, sans jamais rendre le secret', async () => {
		install([
			key(),
			key({ AccessToken: 'token-b', AppName: 'Tablette', DateCreated: '2026-12-02T09:30:00.0000000Z' })
		]);
		const view = await renderKeys();

		expect(view.getByRole('heading', { level: 1, name: 'Clés API' })).toBeInTheDocument();
		expect(view.getByText(/Les applications externes ont besoin d'une clé d'API/)).toBeInTheDocument();

		const row = await view.findByRole('row', { name: /Salon/ });
		expect(within(row).getByText('••••••••••••')).toBeInTheDocument();
		expect(within(row).queryByText('token-a')).toBeNull();

		expect(view.getByRole('columnheader', { name: 'Clé API' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Application' })).toBeInTheDocument();
		expect(view.getByRole('columnheader', { name: 'Date de publication' })).toBeInTheDocument();
		expect(view.getByText('Tablette')).toBeInTheDocument();
		expect(view.queryByText('token-a')).toBeNull();
		expect(view.queryByText('token-b')).toBeNull();
	});

	it('affiche l’état vide puis ouvre la création', async () => {
		install([]);
		const view = await renderKeys();

		expect(await view.findByText('Aucune clé API')).toBeInTheDocument();
		await fireEvent.click(view.getByRole('button', { name: 'Nouvelle clé API' }));

		expect(view.getByRole('dialog', { name: 'Nouvelle clé API' })).toBeInTheDocument();
		expect(view.getByLabelText("Nom de l'application")).toBeInTheDocument();
	});

	it('exige un nom avant de créer', async () => {
		const state = install([]);
		const view = await renderKeys();
		await view.findByText('Aucune clé API');

		await fireEvent.click(view.getByRole('button', { name: 'Nouvelle clé API' }));
		const dialog = view.getByRole('dialog', { name: 'Nouvelle clé API' });

		expect(within(dialog).getByRole('button', { name: 'Créer' })).toBeDisabled();

		await fireEvent.input(view.getByLabelText("Nom de l'application"), {
			target: { value: '   ' }
		});
		expect(within(dialog).getByRole('button', { name: 'Créer' })).toBeDisabled();

		await fireEvent.input(view.getByLabelText("Nom de l'application"), {
			target: { value: 'Tablette' }
		});
		expect(within(dialog).getByRole('button', { name: 'Créer' })).toBeEnabled();
		expect(state.createApps).toEqual([]);
	});

	it('crée une clé, l’affiche une seule fois puis l’oublie', async () => {
		const state = install([]);
		const view = await renderKeys();
		await view.findByText('Aucune clé API');

		await fireEvent.click(view.getByRole('button', { name: 'Nouvelle clé API' }));
		await fireEvent.input(view.getByLabelText("Nom de l'application"), {
			target: { value: 'Tablette' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Créer' }));

		const reveal = await view.findByRole('dialog', { name: 'Clé API créée' });
		expect(state.createApps).toEqual(['Tablette']);
		expect(within(reveal).getByText(CREATED_SECRET)).toBeInTheDocument();
		expect(
			within(reveal).getByText(/elle ne sera plus affichée/i)
		).toBeInTheDocument();
		expect(within(reveal).getByRole('button', { name: 'Copier la clé' })).toBeInTheDocument();

		// La table ne contient jamais le secret, même quand il est révélé.
		const table = view.getByRole('table');
		expect(within(table).queryByText(CREATED_SECRET)).toBeNull();
		expect(storageContains(CREATED_SECRET)).toBe(false);

		await fireEvent.click(within(reveal).getByRole('button', { name: 'Fermer' }));

		expect(view.queryByRole('dialog')).toBeNull();
		expect(view.queryByText(CREATED_SECRET)).toBeNull();
		expect(storageContains(CREATED_SECRET)).toBe(false);
	});

	it('copie la clé révélée dans le presse-papiers', async () => {
		install([]);
		const copied: string[] = [];
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: { writeText: async (value: string) => void copied.push(value) }
		});

		const view = await renderKeys();
		await view.findByText('Aucune clé API');

		await fireEvent.click(view.getByRole('button', { name: 'Nouvelle clé API' }));
		await fireEvent.input(view.getByLabelText("Nom de l'application"), {
			target: { value: 'Tablette' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Créer' }));

		const reveal = await view.findByRole('dialog', { name: 'Clé API créée' });
		await fireEvent.click(within(reveal).getByRole('button', { name: 'Copier la clé' }));

		await waitFor(() => expect(copied).toEqual([CREATED_SECRET]));
		expect(within(reveal).getByRole('button', { name: 'Clé copiée' })).toBeInTheDocument();
	});

	it('révoque après confirmation explicite et retire la ligne', async () => {
		const state = install([
			key(),
			key({ AccessToken: 'token-b', AppName: 'Tablette' })
		]);
		const view = await renderKeys();

		await fireEvent.click(await view.findByRole('button', { name: 'Révoquer la clé de Salon' }));

		const confirm = view.getByRole('dialog', { name: 'Révoquer la clé API' });
		expect(
			within(confirm).getByText(/La connexion de l'application à ce serveur sera brutalement interrompue/)
		).toBeInTheDocument();

		await fireEvent.click(within(confirm).getByRole('button', { name: 'Supprimer' }));

		await waitFor(() => expect(state.revoked).toEqual(['token-a']));
		await waitFor(() => expect(view.queryByText('Salon')).toBeNull());
		expect(view.getByText('Tablette')).toBeInTheDocument();
	});

	it('annule la révocation sans appel serveur', async () => {
		const state = install([key()]);
		const view = await renderKeys();

		await fireEvent.click(await view.findByRole('button', { name: 'Révoquer la clé de Salon' }));
		const confirm = view.getByRole('dialog', { name: 'Révoquer la clé API' });
		await fireEvent.click(within(confirm).getByRole('button', { name: 'Annuler' }));

		expect(view.queryByRole('dialog')).toBeNull();
		expect(state.revoked).toEqual([]);
		expect(view.getByText('Salon')).toBeInTheDocument();
	});

	it('affiche l’erreur de chargement avec une relance', async () => {
		const state = install([key()]);
		state.getStatus = 500;
		const view = await renderKeys();

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.getByText('Échec du chargement des clés API')).toBeInTheDocument();

		state.getStatus = undefined;
		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));

		expect(await view.findByText('Salon')).toBeInTheDocument();
	});

	it('affiche une erreur d’action sans perdre la liste', async () => {
		const state = install([key()]);
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Auth/Keys/:key`, () => new HttpResponse(null, { status: 403 }))
		);
		const view = await renderKeys();

		await fireEvent.click(await view.findByRole('button', { name: 'Révoquer la clé de Salon' }));
		await fireEvent.click(
			within(view.getByRole('dialog', { name: 'Révoquer la clé API' })).getByRole('button', {
				name: 'Supprimer'
			})
		);

		expect(await view.findByRole('alert')).toBeInTheDocument();
		expect(view.getByText('Impossible de révoquer la clé.')).toBeInTheDocument();
		expect(view.getByText('Salon')).toBeInTheDocument();
		expect(state.keys).toHaveLength(1);
	});
});
