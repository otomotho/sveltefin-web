import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import ForgotPasswordPage from '../../src/lib/forgot-password/ForgotPasswordPage.svelte';
import ForgotPasswordPinPage from '../../src/lib/forgot-password/ForgotPasswordPinPage.svelte';
import {
	classifyForgotPasswordResult,
	isHttpUrl
} from '../../src/lib/forgot-password/model.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function publicClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		deviceInfo: { id: 'forgot-password-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function forgotRoute(body: Record<string, unknown>) {
	return http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword`, () => HttpResponse.json(body));
}

function pinRoute(body: Record<string, unknown>) {
	return http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword/Pin`, () => HttpResponse.json(body));
}

describe('mot de passe oublié — modèle', () => {
	it('classe les actions du serveur', () => {
		expect(classifyForgotPasswordResult({ Action: 'ContactAdmin' })).toEqual({
			kind: 'contact-admin'
		});
		expect(classifyForgotPasswordResult({ Action: 'InNetworkRequired' })).toEqual({
			kind: 'in-network'
		});
		expect(classifyForgotPasswordResult({ Action: 'PinCode', PinFile: 'pin.txt' })).toEqual({
			kind: 'pin-file',
			pinFile: 'pin.txt'
		});
		expect(
			classifyForgotPasswordResult({
				Action: 'PinCode',
				PinFile: 'https://example.test/reset'
			})
		).toEqual({ kind: 'pin-redirect', url: 'https://example.test/reset' });
		expect(classifyForgotPasswordResult({})).toEqual({ kind: 'unknown' });
	});

	it('ne reconnaît qu’une URL http(s) absolue', () => {
		expect(isHttpUrl('https://example.test/reset')).toBe(true);
		expect(isHttpUrl('http://example.test/reset')).toBe(true);
		expect(isHttpUrl('pin.txt')).toBe(false);
		expect(isHttpUrl('/config/pin.txt')).toBe(false);
		expect(isHttpUrl(null)).toBe(false);
	});
});

describe('écran mot de passe oublié', () => {
	it('envoie le nom puis propose la saisie du PIN quand le serveur crée un fichier', async () => {
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({ Action: 'PinCode', PinFile: 'pin-1234.txt' });
			})
		);

		const navigations: string[] = [];
		const view = await renderWithProviders(ForgotPasswordPage, {
			props: { client: publicClient(), navigate: (hash: string) => navigations.push(hash) }
		});

		await fireEvent.input(view.getByLabelText(/utilisateur/i), {
			target: { value: 'Camille' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		const success = await view.findByTestId('forgot-password-success');
		expect(body).toEqual({ EnteredUsername: 'Camille' });
		expect(success).toHaveAttribute('data-outcome', 'pin-file');
		expect(success).toHaveTextContent('pin-1234.txt');

		await fireEvent.click(view.getByRole('button', { name: 'OK' }));
		expect(navigations).toEqual(['#/forgotpasswordpin']);
	});

	it('affiche le message « contacter l’admin » et revient à la connexion', async () => {
		server.use(forgotRoute({ Action: 'ContactAdmin' }));

		const navigations: string[] = [];
		const view = await renderWithProviders(ForgotPasswordPage, {
			props: { client: publicClient(), navigate: (hash: string) => navigations.push(hash) }
		});

		await fireEvent.input(view.getByLabelText(/utilisateur/i), {
			target: { value: 'Camille' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		const success = await view.findByTestId('forgot-password-success');
		expect(success).toHaveTextContent(/administrateur système/i);
		await fireEvent.click(view.getByRole('button', { name: 'OK' }));
		expect(navigations).toEqual(['#/login']);
	});

	it('ouvre l’URL du fournisseur externe puis revient à la connexion', async () => {
		server.use(forgotRoute({ Action: 'PinCode', PinFile: 'https://example.test/reset' }));

		const opened: string[] = [];
		const navigations: string[] = [];
		const view = await renderWithProviders(ForgotPasswordPage, {
			props: {
				client: publicClient(),
				navigate: (hash: string) => navigations.push(hash),
				openUrl: (url: string) => opened.push(url)
			}
		});

		await fireEvent.input(view.getByLabelText(/utilisateur/i), {
			target: { value: 'Camille' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		await view.findByTestId('forgot-password-success');
		expect(opened).toEqual(['https://example.test/reset']);

		await fireEvent.click(view.getByRole('button', { name: 'OK' }));
		expect(navigations).toEqual(['#/login']);
	});

	it('affiche l’erreur réseau et laisse le formulaire actif', async () => {
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword`, () =>
				HttpResponse.json({ message: 'boom' }, { status: 500 })
			)
		);

		const view = await renderWithProviders(ForgotPasswordPage, {
			props: { client: publicClient() }
		});

		await fireEvent.input(view.getByLabelText(/utilisateur/i), {
			target: { value: 'Camille' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		await waitFor(() => {
			expect(view.getByTestId('forgot-password-error')).toBeInTheDocument();
		});
		expect(view.getByLabelText(/utilisateur/i)).toBeInTheDocument();
	});

	it('refuse un nom vide sans appel réseau', async () => {
		const view = await renderWithProviders(ForgotPasswordPage, {
			props: { client: publicClient() }
		});

		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		expect(await view.findByTestId('forgot-password-error')).toHaveTextContent(
			/saisissez votre nom/i
		);
	});
});

describe('écran réinitialisation par code PIN', () => {
	it('réinitialise et liste les comptes concernés', async () => {
		let body: unknown = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Users/ForgotPassword/Pin`, async ({ request }) => {
				body = await request.json();
				return HttpResponse.json({ Success: true, UsersReset: ['Camille', 'Alex'] });
			})
		);

		const navigations: string[] = [];
		const view = await renderWithProviders(ForgotPasswordPinPage, {
			props: { client: publicClient(), navigate: (hash: string) => navigations.push(hash) }
		});

		await fireEvent.input(view.getByLabelText(/code pin/i), { target: { value: '1234' } });
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		const success = await view.findByTestId('forgot-password-pin-success');
		expect(body).toEqual({ Pin: '1234' });
		expect(success).toHaveTextContent('Camille');
		expect(success).toHaveTextContent('Alex');

		await fireEvent.click(view.getByRole('button', { name: 'OK' }));
		expect(navigations).toEqual(['#/login']);
	});

	it('affiche le refus d’un PIN invalide et laisse réessayer', async () => {
		server.use(pinRoute({ Success: false }));

		const view = await renderWithProviders(ForgotPasswordPinPage, {
			props: { client: publicClient() }
		});

		await fireEvent.input(view.getByLabelText(/code pin/i), { target: { value: '0000' } });
		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		expect(await view.findByTestId('forgot-password-pin-error')).toHaveTextContent(
			/invalide ou a expiré/i
		);
		expect(view.getByLabelText(/code pin/i)).toBeInTheDocument();
	});

	it('refuse un PIN vide sans appel réseau', async () => {
		const view = await renderWithProviders(ForgotPasswordPinPage, {
			props: { client: publicClient() }
		});

		await fireEvent.click(view.getByRole('button', { name: 'Soumettre' }));

		expect(await view.findByTestId('forgot-password-pin-error')).toHaveTextContent(
			/saisissez le code pin/i
		);
	});
});
