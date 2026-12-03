import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { writeCredentials } from '#lib/connection/index.js';
import QuickConnectPage from '#lib/quickconnect/QuickConnectPage.svelte';
import { createSessionStore } from '#lib/session/session.svelte.js';
import { DEMO_SERVER_ID, DEMO_USER_ID, userResponse } from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const TOKEN = 'quick-connect-authorizer-token';
const OTHER_USER_ID = '7a6b5c4d3e2f10908172a3b4c5d6e7f8';
const DISABLED_USER_ID = '5e4d3c2b1a09182736455463728190a1';

const ADMIN_USER = {
	...userResponse,
	Policy: { ...userResponse.Policy, IsAdministrator: true }
};

const OTHER_USER = { ...userResponse, Id: OTHER_USER_ID, Name: 'invité' };
const DISABLED_USER = {
	...userResponse,
	Id: DISABLED_USER_ID,
	Name: 'désactivé',
	Policy: { ...userResponse.Policy, IsDisabled: true }
};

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
					DateLastAccessed: 1,
					AccessToken: TOKEN,
					UserId: DEMO_USER_ID
				}
			]
		},
		localStorage
	);

	return localStorage;
}

interface AuthorizationCall {
	readonly code: string | null;
	readonly userId: string | null;
}

interface HarnessOptions {
	readonly admin?: boolean;
	readonly query?: Record<string, string>;
	readonly authorizeStatus?: number;
	readonly usersStatus?: number;
}

async function renderAuthorizer(options: HarnessOptions = {}) {
	const storage = seededStorage();
	const admin = options.admin ?? false;
	const calls: AuthorizationCall[] = [];

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () =>
			HttpResponse.json(admin ? ADMIN_USER : userResponse)
		),
		http.get(`${JELLYFIN_ORIGIN}/Users`, () =>
			options.usersStatus && options.usersStatus !== 200
				? HttpResponse.json({ message: 'forbidden' }, { status: options.usersStatus })
				: HttpResponse.json([userResponse, OTHER_USER, DISABLED_USER])
		),
		http.post(`${JELLYFIN_ORIGIN}/QuickConnect/Authorize`, ({ request }) => {
			const url = new URL(request.url);
			calls.push({ code: url.searchParams.get('code'), userId: url.searchParams.get('userId') });

			const status = options.authorizeStatus ?? 200;
			return status === 200
				? HttpResponse.json(true)
				: HttpResponse.json({ message: 'refusé' }, { status });
		})
	);

	const session = createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
	await session.restore();

	const view = await renderWithProviders(QuickConnectPage, {
		props: { session, storage, query: options.query ?? {} }
	});

	return { ...view, calls, session };
}

async function submitCode(
	view: Awaited<ReturnType<typeof renderAuthorizer>>,
	code: string
): Promise<void> {
	const input = await view.findByLabelText(/code de connexion rapide/i);
	await fireEvent.input(input, { target: { value: code } });
	await fireEvent.submit(view.container.querySelector('form')!);
}

describe('écran QuickConnect — autoriseur', () => {
	it('affiche le formulaire, décrit le code et place le focus sur la saisie', async () => {
		const view = await renderAuthorizer();

		expect(view.getByRole('heading', { level: 1, name: /connexion rapide/i })).toBeInTheDocument();
		expect(view.getByText(/entrez le code affiché ci-dessous/i)).toBeInTheDocument();

		const input = view.getByLabelText(/code de connexion rapide/i);
		await waitFor(() => expect(input).toHaveFocus());
		expect(view.getByRole('button', { name: /^autoriser$/i })).toBeEnabled();
		// Un utilisateur non administrateur autorise pour lui-même : pas de sélecteur.
		expect(view.queryByLabelText(/^utilisateur$/i)).not.toBeInTheDocument();
	});

	it('normalise les espaces puis autorise le code pour l’utilisateur courant', async () => {
		const view = await renderAuthorizer();

		await submitCode(view, '482 913');

		await waitFor(() => expect(view.calls).toEqual([{ code: '482913', userId: DEMO_USER_ID }]));
		expect(await view.findByRole('status')).toHaveTextContent(/authentifié votre appareil/i);
		expect(view.getByRole('link', { name: /retour à l.accueil/i })).toHaveAttribute(
			'href',
			'#/home'
		);
	});

	it('administrateur : liste filtrée des comptes, utilisateur courant par défaut', async () => {
		const view = await renderAuthorizer({ admin: true });

		const select = await view.findByLabelText(/^utilisateur$/i);
		expect(select).toHaveValue(DEMO_USER_ID);

		const options = Array.from((select as HTMLSelectElement).options).map((option) => option.text);
		expect(options).toEqual(['thomas', 'invité']);
	});

	it('administrateur : ?userId= présélectionne l’utilisateur demandé', async () => {
		const view = await renderAuthorizer({
			admin: true,
			query: { userId: OTHER_USER_ID }
		});

		const select = await view.findByLabelText(/^utilisateur$/i);
		expect(select).toHaveValue(OTHER_USER_ID);
	});

	it('administrateur : le choix du sélecteur est envoyé à l’autorisation', async () => {
		const view = await renderAuthorizer({ admin: true });

		const select = (await view.findByLabelText(/^utilisateur$/i)) as HTMLSelectElement;
		const option = Array.from(select.options).find((entry) => entry.value === OTHER_USER_ID);
		if (!option) throw new Error('Option « invité » absente.');
		option.selected = true;
		await fireEvent.change(select);
		expect(select).toHaveValue(OTHER_USER_ID);
		await submitCode(view, '482913');

		await waitFor(() => expect(view.calls).toEqual([{ code: '482913', userId: OTHER_USER_ID }]));
	});

	it('un code incomplet est refusé localement, sans requête, et le champ reprend le focus', async () => {
		const view = await renderAuthorizer();

		await submitCode(view, '12');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/code de connexion rapide invalide/i);
		expect(view.calls).toEqual([]);
		const input = view.getByLabelText(/code de connexion rapide/i);
		expect(input).toHaveAttribute('aria-invalid', 'true');
		await waitFor(() => expect(input).toHaveFocus());
	});

	it('un code inconnu (404) est annoncé comme tel, l’alerte prend le focus', async () => {
		const view = await renderAuthorizer({ authorizeStatus: 404 });

		await submitCode(view, '482913');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/code de connexion rapide inconnu/i);
		await waitFor(() => expect(alert).toHaveFocus());
	});

	it('un utilisateur invalide (403) est distinct d’un code inconnu', async () => {
		const view = await renderAuthorizer({ authorizeStatus: 403 });

		await submitCode(view, '482913');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/utilisateur sélectionné n’est pas disponible/i);
		expect(alert).not.toHaveTextContent(/inconnu/i);
	});

	it('un serveur injoignable est une erreur de connexion, pas un code invalide', async () => {
		const view = await renderAuthorizer({ authorizeStatus: 503 });

		await submitCode(view, '482913');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/échec de connexion/i);
		expect(alert).toHaveTextContent(/impossibilité de nous connecter/i);
	});

	it('si la liste des comptes échoue, l’administrateur autorise encore pour lui-même', async () => {
		const view = await renderAuthorizer({ admin: true, usersStatus: 500 });

		const select = await view.findByLabelText(/^utilisateur$/i);
		expect(Array.from((select as HTMLSelectElement).options).map((o) => o.text)).toEqual([
			'thomas'
		]);
		expect(select).toHaveValue(DEMO_USER_ID);
	});
});
