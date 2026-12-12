import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import { ApiRequestError, type JellyfinApiClient } from '#lib/api/index.js';
import { writeCredentials } from '#lib/connection/index.js';
import LoginPage from '#lib/login/LoginPage.svelte';
import { createSessionStore } from '#lib/session/session.svelte.js';
import { DEMO_SERVER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

const TOKEN = 'jeton-connexion-rapide';
const CODE = '482913';
const SECRET = 'secret-connexion-rapide';

interface QuickConnectClientOptions {
	/** Nombre de pollings « non approuvés » avant l'approbation. */
	readonly pendingPolls?: number;
	/** Erreur levée par `Initiate` (serveur qui refuse la connexion rapide). */
	readonly initiateError?: unknown;
}

function seededStorage(): Storage {
	localStorage.clear();
	writeCredentials(
		{
			Servers: [
				{
					Id: DEMO_SERVER_ID,
					Name: 'guinness',
					ManualAddress: JELLYFIN_ORIGIN,
					LastConnectionMode: 2,
					DateLastAccessed: 1
				}
			]
		},
		localStorage
	);

	return localStorage;
}

function quickConnectClient(options: QuickConnectClientOptions = {}) {
	let polls = 0;
	let pending = options.pendingPolls ?? 1;

	const client = {
		initiateQuickConnect: async () => {
			if (options.initiateError) throw options.initiateError;
			return { Secret: SECRET, Code: CODE, Authenticated: false };
		},
		connectQuickConnect: async (secret: string) => {
			expect(secret).toBe(SECRET);
			polls += 1;
			if (pending > 0) {
				pending -= 1;
				return { Secret: SECRET, Code: CODE, Authenticated: false };
			}

			return { Secret: SECRET, Code: CODE, Authenticated: true };
		},
		authenticateWithQuickConnect: async (secret: string) => {
			expect(secret).toBe(SECRET);
			return { User: userResponse, AccessToken: TOKEN, ServerId: DEMO_SERVER_ID };
		},
		getPublicSystemInfo: async () => ({ Id: DEMO_SERVER_ID, ServerName: 'guinness' }),
		getBrandingOptions: async () => ({
			LoginDisclaimer: '',
			CustomCss: '',
			SplashscreenEnabled: false
		})
	};

	return {
		client: client as unknown as JellyfinApiClient,
		polls: () => polls
	};
}

async function renderQuickConnectLogin(
	options: QuickConnectClientOptions & { prefer?: boolean } = {}
) {
	const storage = seededStorage();
	const harness = quickConnectClient(options);
	const navigations: string[] = [];
	const session = createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		createClient: () => harness.client,
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});

	const view = await renderWithProviders(LoginPage, {
		props: {
			session,
			storage,
			createClient: () => harness.client,
			quickConnectPollMs: 5,
			preferQuickConnect: options.prefer ?? false,
			navigate: (hash: string) => navigations.push(hash)
		}
	});

	return { view, navigations, harness };
}

describe('connexion rapide — parcours de connexion', () => {
	it('affiche le code, sonde /QuickConnect/Connect puis ouvre la session', async () => {
		const { view, navigations, harness } = await renderQuickConnectLogin({ pendingPolls: 1 });

		await fireEvent.click(view.getByRole('button', { name: /^connexion rapide$/i }));

		const code = await view.findByTestId('quick-connect-code');
		expect(code).toHaveTextContent(CODE);
		expect(view.getByRole('status')).toHaveTextContent(/en attente d’autorisation/i);

		await waitFor(() => expect(navigations).toEqual(['#/home']));
		expect(harness.polls()).toBe(2);
	});

	it('sur TV / grand écran, démarre seul avant le mot de passe', async () => {
		const { view, navigations } = await renderQuickConnectLogin({
			prefer: true,
			pendingPolls: 0
		});

		expect(await view.findByTestId('quick-connect-code')).toHaveTextContent(CODE);
		await waitFor(() => expect(navigations).toEqual(['#/home']));
	});

	it('annuler arrête le polling et rend le bouton de départ', async () => {
		const { view, navigations, harness } = await renderQuickConnectLogin({ pendingPolls: 50 });

		await fireEvent.click(view.getByRole('button', { name: /^connexion rapide$/i }));
		await view.findByTestId('quick-connect-code');

		await fireEvent.click(view.getByRole('button', { name: /annuler la connexion rapide/i }));

		expect(view.getByRole('button', { name: /^connexion rapide$/i })).toBeInTheDocument();
		const pollsAtCancel = harness.polls();
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(harness.polls()).toBe(pollsAtCancel);
		expect(navigations).toEqual([]);
	});

	it('serveur qui refuse la connexion rapide : erreur traduite et reprise possible', async () => {
		const { view } = await renderQuickConnectLogin({
			initiateError: new ApiRequestError('unauthorized', '/QuickConnect/Initiate', {
				status: 401
			})
		});

		await fireEvent.click(view.getByRole('button', { name: /^connexion rapide$/i }));

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/n’est pas activée sur ce serveur/i);
		expect(view.getByRole('button', { name: /réessayer/i })).toBeInTheDocument();
		expect(view.getByRole('button', { name: /^annuler$/i })).toBeInTheDocument();
	});
});
