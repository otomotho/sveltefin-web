import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import type { AuthenticationResult } from '@jellyfin/sdk/lib/generated-client/models';

import {
	CREDENTIALS_STORAGE_KEY,
	readCredentials,
	writeCredentials
} from '#lib/connection/index.js';
import LoginPage from '#lib/login/LoginPage.svelte';
import { createSessionStore } from '#lib/session/session.svelte.js';
import {
	DEMO_SERVER_ID,
	DEMO_USER_ID,
	publicSystemInfoResponse,
	userResponse
} from '../fixtures/api';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const TOKEN = 'login-fixture-token';
const PASSWORD = 'mot-de-passe-très-secret';

interface Navigation {
	readonly hash: string;
	readonly replace?: boolean;
}

function seededStorage(overrides: Record<string, unknown> = {}): Storage {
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
					...overrides
				}
			]
		},
		localStorage
	);

	return localStorage;
}

function authResult(token = TOKEN): AuthenticationResult {
	return { User: userResponse, AccessToken: token, ServerId: DEMO_SERVER_ID };
}

function createSession(storage: Storage = seededStorage()) {
	return createSessionStore({
		storage,
		serverId: DEMO_SERVER_ID,
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: 1_000
	});
}

async function renderLogin(
	options: {
		session?: ReturnType<typeof createSession>;
		query?: Record<string, string>;
		storage?: Storage;
		sameOrigin?: string | null | (() => string | null);
	} = {}
) {
	const navigations: Navigation[] = [];
	const session = options.session ?? createSession(options.storage);
	const view = await renderWithProviders(LoginPage, {
		props: {
			session,
			query: options.query ?? {},
			...(options.sameOrigin ? { sameOrigin: options.sameOrigin } : {}),
			navigate: (hash: string, navigationOptions?: { replace?: boolean }) => {
				navigations.push({ hash, replace: navigationOptions?.replace });
			}
		}
	});

	return { view, session, navigations };
}

function usernameField(view: Awaited<ReturnType<typeof renderLogin>>['view']) {
	return view.getByLabelText(/^utilisateur$/i);
}

function passwordField(view: Awaited<ReturnType<typeof renderLogin>>['view']) {
	return view.getByLabelText(/^mot de passe$/i);
}

async function submit(
	view: Awaited<ReturnType<typeof renderLogin>>['view'],
	username: string,
	password: string
): Promise<void> {
	await fireEvent.input(usernameField(view), { target: { value: username } });
	await fireEvent.input(passwordField(view), { target: { value: password } });
	await fireEvent.submit(view.container.querySelector('form')!);
}

describe('login — état initial', () => {
	it('affiche le formulaire, le nom du serveur et les liens secondaires', async () => {
		const { view } = await renderLogin();

		expect(
			view.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
		).toBeInTheDocument();
		expect(await view.findByText('guinness')).toBeInTheDocument();
		expect(view.getByRole('link', { name: /mot de passe oublié/i })).toHaveAttribute(
			'href',
			'#/forgotpassword'
		);
		expect(view.getByRole('link', { name: /changer de serveur/i })).toHaveAttribute(
			'href',
			'#/selectserver'
		);
	});

	it('place le focus sur le champ utilisateur et coche « se souvenir de moi »', async () => {
		const { view } = await renderLogin();

		expect(usernameField(view)).toHaveFocus();
		expect(view.getByRole('checkbox', { name: /se souvenir de moi/i })).toBeChecked();
	});

	it('découvre le serveur qui sert le document quand aucun serveur n’est mémorisé', async () => {
		const origin = 'http://maison.test';
		server.use(
			http.get(`${origin}/System/Info/Public`, () =>
				HttpResponse.json({ Id: 'id-origin', ServerName: 'Maison', Version: '10.11.6' })
			),
			http.get(`${origin}/Branding/Configuration`, () =>
				HttpResponse.json({ LoginDisclaimer: '', CustomCss: '', SplashscreenEnabled: false })
			)
		);

		localStorage.clear();
		const { view } = await renderLogin({ storage: localStorage, sameOrigin: origin });

		expect(await view.findByText('Maison')).toBeInTheDocument();
		expect(view.queryByText(/aucun serveur n’est configuré/i)).not.toBeInTheDocument();
		expect(readCredentials(localStorage).Servers).toMatchObject([
			{ Id: 'id-origin', Name: 'Maison', ManualAddress: origin }
		]);
	});

	it('signale l’absence de serveur configuré', async () => {
		localStorage.clear();
		const { view } = await renderLogin({ storage: localStorage });

		expect(await view.findByText(/aucun serveur n’est configuré/i)).toBeInTheDocument();
		expect(view.getByRole('link', { name: /ajouter un serveur/i })).toHaveAttribute(
			'href',
			'#/selectserver'
		);
	});

	it('affiche les utilisateurs récents mémorisés et préremplit le nom', async () => {
		const storage = seededStorage();
		const credentials = readCredentials(storage);
		writeCredentials(
			{
				...credentials,
				RecentUsers: {
					[DEMO_SERVER_ID]: [
						{ Id: DEMO_USER_ID, Name: 'Ada' },
						{ Id: 'ancien-utilisateur', Name: 'Grace' }
					]
				}
			},
			storage
		);

		const { view } = await renderLogin({ storage });
		const recent = view.getByRole('button', { name: /utiliser le compte ada/i });

		await fireEvent.click(recent);

		expect(usernameField(view)).toHaveValue('Ada');
		expect(passwordField(view)).toHaveFocus();
	});
});

describe('login — succès', () => {
	it('authentifie puis redirige vers #/home', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view, navigations } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/home', replace: undefined }]));
		expect(view.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('ne conserve jamais le mot de passe dans le stockage', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);
		await waitFor(() => expect(readCredentials(localStorage).Servers[0].AccessToken).toBe(TOKEN));

		expect(localStorage.getItem(CREDENTIALS_STORAGE_KEY) ?? '').not.toContain(PASSWORD);
		expect(localStorage.getItem('_deviceId2') ?? '').not.toContain(PASSWORD);
	});

	it('mémorise l’utilisateur récent sans son mot de passe', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => {
			const recents = (readCredentials(localStorage) as { RecentUsers?: Record<string, unknown> })
				.RecentUsers?.[DEMO_SERVER_ID];
			expect(recents).toEqual([{ Id: DEMO_USER_ID, Name: 'thomas' }]);
		});
		expect(localStorage.getItem(CREDENTIALS_STORAGE_KEY) ?? '').not.toContain(PASSWORD);
	});

	it('honore le retour demandé par ?returnUrl=', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view, navigations } = await renderLogin({ query: { returnUrl: '#/movies' } });
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/movies', replace: undefined }]));
	});

	it('comprend aussi le paramètre `url` de la référence, encodé', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view, navigations } = await renderLogin({ query: { url: '%23%2Fseries' } });
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/series', replace: undefined }]));
	});

	it('refuse une redirection externe et retombe sur #/home', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view, navigations } = await renderLogin({
			query: { returnUrl: 'https://attaque.test/phish' }
		});
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/home', replace: undefined }]));
	});

	it('conserve le jeton quand « se souvenir de moi » reste coché', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(readCredentials(localStorage).Servers[0].AccessToken).toBe(TOKEN));
		expect(localStorage.getItem('enableAutoLogin')).toBe('true');
	});

	it('efface le jeton persistant mais garde la session quand « se souvenir » est décoché', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () =>
				HttpResponse.json(authResult())
			)
		);

		const { view, session } = await renderLogin();
		await fireEvent.click(view.getByRole('checkbox', { name: /se souvenir de moi/i }));
		expect(view.getByRole('checkbox', { name: /se souvenir de moi/i })).not.toBeChecked();

		await submit(view, 'thomas', PASSWORD);

		await waitFor(() => expect(session.status).toBe('signedIn'));
		expect(readCredentials(localStorage).Servers[0].AccessToken).toBeNull();
		expect(readCredentials(localStorage).Servers[0].UserId).toBeNull();
		expect(localStorage.getItem('enableAutoLogin')).toBe('false');
	});

	it('désactive le bouton et annonce le chargement pendant la requête', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});

		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, async () => {
				await gate;
				return HttpResponse.json(authResult());
			})
		);

		const { view, navigations } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		const submitButton = view.getByRole('button', { name: /connexion en cours/i });
		expect(submitButton).toBeDisabled();
		expect(view.getByRole('status')).toHaveTextContent(/connexion en cours/i);

		release();
		await waitFor(() => expect(navigations).toHaveLength(1));
	});
});

describe('login — erreurs distinctes', () => {
	it('mauvais mot de passe : message d’identifiants invalides, annoncé', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`,
				() => new HttpResponse('Invalid username or password.', { status: 401 })
			)
		);

		const { view, navigations } = await renderLogin();
		await submit(view, 'thomas', 'faux');

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/nom d'utilisateur ou mot de passe incorrect/i);
		expect(passwordField(view)).toHaveValue('');
		expect(navigations).toEqual([]);
	});

	it('compte désactivé : message d’autorisation distinct', async () => {
		server.use(
			http.post(
				`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`,
				() => new HttpResponse('The account is disabled.', { status: 403 })
			)
		);

		const { view } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/n'êtes pas autorisé à accéder au serveur/i);
		expect(alert).not.toHaveTextContent(/nom d'utilisateur ou mot de passe incorrect/i);
	});

	it('serveur injoignable : titre et message de connexion distincts', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/AuthenticateByName`, () => HttpResponse.error())
		);

		const { view } = await renderLogin();
		await submit(view, 'thomas', PASSWORD);

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/échec de connexion/i);
		expect(alert).toHaveTextContent(/impossibilité de nous connecter au serveur/i);
	});

	it('aucun serveur : message dédié et lien d’ajout', async () => {
		localStorage.clear();
		const { view } = await renderLogin({ storage: localStorage });
		await submit(view, 'thomas', PASSWORD);

		const alert = await view.findByRole('alert');
		expect(alert).toHaveTextContent(/aucun serveur n’est configuré/i);
		expect(view.getByRole('link', { name: /ajouter un serveur/i })).toHaveAttribute(
			'href',
			'#/selectserver'
		);
	});
});

describe('login — session déjà ouverte', () => {
	it('redirige immédiatement vers #/home sans rejouer le formulaire', async () => {
		const storage = seededStorage({ AccessToken: TOKEN, UserId: DEMO_USER_ID });
		const session = createSession(storage);
		await session.restore();
		expect(session.status).toBe('signedIn');

		const { view, navigations } = await renderLogin({ session, storage });

		await waitFor(() => expect(navigations).toEqual([{ hash: '#/home', replace: true }]));
		expect(view.queryByRole('form')).not.toBeInTheDocument();
	});
});

describe('login — branding', () => {
	it('privilégie le nom public du serveur et retombe sur le nom mémorisé', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/System/Info/Public`, () =>
				HttpResponse.json({ ...publicSystemInfoResponse, ServerName: 'Beerlover' })
			)
		);

		const { view } = await renderLogin();

		expect(await view.findByText('Beerlover')).toBeInTheDocument();
	});

	it('affiche le nom mémorisé si le serveur ne répond pas', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/System/Info/Public`, () => HttpResponse.error()));

		const { view } = await renderLogin();

		expect(await view.findByText('guinness')).toBeInTheDocument();
	});

	it('affiche le splashscreen activé avec une URL versionnée et l’avertissement', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json({
					LoginDisclaimer: 'Bienvenue sur guinness',
					CustomCss: '',
					SplashscreenEnabled: true
				})
			)
		);

		const { view } = await renderLogin();

		const image = await view.findByRole('img', { name: /aperçu de l’image de connexion/i });
		expect(image.getAttribute('src')).toMatch(/\/Branding\/Splashscreen\?t=\d+$/);
		expect(await view.findByText('Bienvenue sur guinness')).toBeInTheDocument();
	});

	it('masque l’image quand le splashscreen est désactivé mais garde l’avertissement', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json({
					LoginDisclaimer: 'Serveur privé',
					CustomCss: '',
					SplashscreenEnabled: false
				})
			)
		);

		const { view } = await renderLogin();

		expect(await view.findByText('Serveur privé')).toBeInTheDocument();
		expect(
			view.queryByRole('img', { name: /aperçu de l’image de connexion/i })
		).not.toBeInTheDocument();
	});

	it('reste utilisable quand la configuration de marque échoue', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				new HttpResponse(null, { status: 500 })
			)
		);

		const { view } = await renderLogin();

		expect(await view.findByText('guinness')).toBeInTheDocument();
		expect(
			view.getByRole('heading', { level: 1, name: /merci de vous identifier/i })
		).toBeInTheDocument();
	});
});
