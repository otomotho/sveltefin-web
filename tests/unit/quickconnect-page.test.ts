import { fireEvent, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { readCredentials, writeCredentials } from '#lib/connection/index.js';
import QuickConnectPage from '#lib/quickconnect/QuickConnectPage.svelte';
import type { QuickConnectScheduler } from '#lib/quickconnect/store.svelte.js';
import { createSessionStore } from '#lib/session/session.svelte.js';
import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const TOKEN = 'quick-connect-e2e-token';
const CODE = '482913';
const SECRET = 'secret-482913';

class ManualScheduler implements QuickConnectScheduler {
	#queue: Array<{ handle: symbol; callback: () => void; delayMs: number }> = [];

	get pending(): number {
		return this.#queue.length;
	}

	set(callback: () => void, delayMs: number): unknown {
		const handle = Symbol('timer');
		this.#queue.push({ handle, callback, delayMs });
		return handle;
	}

	clear(handle: unknown): void {
		this.#queue = this.#queue.filter((entry) => entry.handle !== handle);
	}

	async runNext(): Promise<void> {
		const next = this.#queue.shift();
		if (!next) throw new Error('Aucun poll planifié.');
		next.callback();
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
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

function mockQuickConnect(
	options: {
		initiateStatus?: number;
		code?: string;
		state?: () => { status?: number; body?: unknown };
	} = {}
): { polls: number; exchanges: number } {
	const counters = { polls: 0, exchanges: 0 };

	server.use(
		http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Initiate`, () =>
			options.initiateStatus && options.initiateStatus !== 200
				? HttpResponse.json({ message: 'nope' }, { status: options.initiateStatus })
				: HttpResponse.json({ Secret: SECRET, Code: options.code ?? CODE, Authenticated: false })
		),
		http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, () => {
			counters.polls += 1;
			const next = options.state?.() ?? {
				status: 200,
				body: { Secret: SECRET, Code: options.code ?? CODE, Authenticated: false }
			};

			return HttpResponse.json(next.body ?? {}, { status: next.status ?? 200 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateWithQuickConnect`, () => {
			counters.exchanges += 1;
			return HttpResponse.json({
				User: userResponse,
				AccessToken: TOKEN,
				ServerId: DEMO_SERVER_ID
			});
		})
	);

	return counters;
}

function createSession(storage: Storage = seededStorage()) {
	return createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
}

interface RenderOptions {
	storage?: Storage;
	session?: ReturnType<typeof createSession>;
	query?: Record<string, string>;
	scheduler?: ManualScheduler;
	navigate?: (hash: string, options?: { replace?: boolean }) => void;
}

async function renderPage(options: RenderOptions = {}) {
	const storage = options.storage ?? seededStorage();
	const session = options.session ?? createSession(storage);
	const scheduler = options.scheduler ?? new ManualScheduler();
	const navigations: string[] = [];

	const view = await renderWithProviders(QuickConnectPage, {
		props: {
			session,
			storage,
			scheduler,
			query: options.query ?? {},
			navigate:
				options.navigate ??
				((hash: string) => {
					navigations.push(hash);
				})
		}
	});

	return { ...view, session, scheduler, storage, navigations };
}

beforeEach(() => {
	// Pas de presse-papiers par défaut : chaque test qui en a besoin le pose.
	Object.defineProperty(window.navigator, 'clipboard', {
		configurable: true,
		value: undefined
	});
});

afterEach(() => {
	Object.defineProperty(window.navigator, 'clipboard', {
		configurable: true,
		value: undefined
	});
});

describe('écran QuickConnect — attente', () => {
	it('initie, affiche le code groupé et l’annonce chiffre par chiffre', async () => {
		mockQuickConnect();
		const { getByTestId, getByRole } = await renderPage();

		await waitFor(() => expect(getByTestId('quickconnect-code')).toHaveTextContent('482 913'));

		const announcement = getByTestId('quickconnect-announcement');
		expect(announcement).toHaveAttribute('role', 'status');
		expect(announcement).toHaveTextContent('Saisir le code 4 8 2 9 1 3 pour se connecter');
		expect(getByRole('link', { name: /annuler/i })).toHaveAttribute('href', '#/login');
	});

	it('copie le code depuis le bouton et annonce la copie', async () => {
		const copied: string[] = [];
		Object.defineProperty(window.navigator, 'clipboard', {
			configurable: true,
			value: { writeText: async (value: string) => void copied.push(value) }
		});
		mockQuickConnect();
		const { findByRole, getByTestId } = await renderPage();

		await fireEvent.click(await findByRole('button', { name: /copier le code/i }));

		expect(copied).toEqual([CODE]);
		await waitFor(() =>
			expect(getByTestId('quickconnect-announcement')).toHaveTextContent(/code copié/i)
		);
	});
});

describe('écran QuickConnect — succès', () => {
	it('après approbation, enregistre le jeton, ouvre la session et redirige vers #/home', async () => {
		mockQuickConnect({
			state: () => ({
				status: 200,
				body: { Secret: SECRET, Code: CODE, Authenticated: true }
			})
		});
		const { scheduler, session, storage, navigations, findByTestId } = await renderPage();

		await findByTestId('quickconnect-code');
		await scheduler.runNext();

		await waitFor(() => expect(navigations).toEqual(['#/home']));
		expect(session.status).toBe('signedIn');
		expect(session.currentUser?.id).toBe(DEMO_USER_ID);

		const stored = readCredentials(storage).Servers.find((entry) => entry.Id === DEMO_SERVER_ID);
		expect(stored?.AccessToken).toBe(TOKEN);
		expect(stored?.UserId).toBe(DEMO_USER_ID);
	});

	it('respecte ?returnUrl= comme le login', async () => {
		mockQuickConnect({
			state: () => ({
				status: 200,
				body: { Secret: SECRET, Code: CODE, Authenticated: true }
			})
		});
		const { scheduler, navigations, findByTestId } = await renderPage({
			query: { returnUrl: '#/movies' }
		});

		await findByTestId('quickconnect-code');
		await scheduler.runNext();

		await waitFor(() => expect(navigations).toEqual(['#/movies']));
	});
});

describe('écran QuickConnect — échecs', () => {
	it('code expiré : alerte, polling arrêté, « Réessayer » demande un nouveau code', async () => {
		const counters = mockQuickConnect({
			state: () => ({ status: 404, body: { message: 'Unknown secret' } })
		});
		const { scheduler, findByTestId, findByRole, getByRole, container } = await renderPage();

		await findByTestId('quickconnect-code');
		await scheduler.runNext();

		const alert = await findByRole('alert');
		expect(alert).toHaveTextContent(/code expiré/i);
		expect(scheduler.pending).toBe(0);
		expect(counters.polls).toBe(1);

		const codes: string[] = [];
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Initiate`, () =>
				HttpResponse.json({ Secret: 'secret-2', Code: '111222', Authenticated: false })
			),
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Connect`, () => {
				codes.push('poll');
				return HttpResponse.json({ Secret: 'secret-2', Code: '111222', Authenticated: false });
			})
		);

		await fireEvent.click(getByRole('button', { name: /réessayer/i }));

		await waitFor(() => expect(getByTestIdText(container, 'quickconnect-code')).toBe('111 222'));
		expect(scheduler.pending).toBe(1);
		expect(codes).toEqual([]);
	});

	it('refus explicite : message distinct et arrêt du polling', async () => {
		mockQuickConnect({
			state: () => ({
				status: 200,
				body: { Secret: SECRET, Code: CODE, Authenticated: true }
			})
		});
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateWithQuickConnect`, () =>
				HttpResponse.json({ message: 'nope' }, { status: 403 })
			)
		);
		const { scheduler, findByTestId, findByRole } = await renderPage();

		await findByTestId('quickconnect-code');
		await scheduler.runNext();

		const alert = await findByRole('alert');
		expect(alert).toHaveTextContent(/approbation refusée/i);
		expect(alert).toHaveTextContent(/désactivée avant/i);
		expect(scheduler.pending).toBe(0);
	});

	it('erreur réseau à l’initiation : alerte serveur injoignable, pas de polling', async () => {
		mockQuickConnect({ initiateStatus: 503 });
		const { findByRole, scheduler } = await renderPage();

		const alert = await findByRole('alert');
		expect(alert).toHaveTextContent(/échec de connexion/i);
		expect(alert).toHaveTextContent(/impossibilité de nous connecter/i);
		expect(scheduler.pending).toBe(0);
	});

	it('un 5xx répété pendant le polling finit en erreur bornée', async () => {
		const counters = mockQuickConnect({
			state: () => ({ status: 503, body: { message: 'down' } })
		});
		const { scheduler, findByTestId, findByRole } = await renderPage();

		await findByTestId('quickconnect-code');
		for (let attempt = 0; attempt < 3; attempt += 1) await scheduler.runNext();

		const alert = await findByRole('alert');
		expect(alert).toHaveTextContent(/échec de connexion/i);
		expect(counters.polls).toBe(3);
		expect(scheduler.pending).toBe(0);
	});
});

describe('écran QuickConnect — démontage', () => {
	it('aucun timer résiduel après démontage', async () => {
		mockQuickConnect();
		const { scheduler, findByTestId, unmount } = await renderPage();

		await findByTestId('quickconnect-code');
		expect(scheduler.pending).toBe(1);

		unmount();
		expect(scheduler.pending).toBe(0);
	});
});

function getByTestIdText(container: HTMLElement, testId: string): string {
	return container.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? '';
}
