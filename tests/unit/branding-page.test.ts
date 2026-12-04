import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type BrandingOptionsDto } from '#lib/api/index.js';
import BrandingPanel from '#lib/dashboard/branding/BrandingPanel.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

function makeClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'branding-page-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'branding-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function branding(overrides: BrandingOptionsDto = {}): BrandingOptionsDto {
	return {
		LoginDisclaimer: '',
		CustomCss: '',
		SplashscreenEnabled: false,
		...overrides
	};
}

async function renderPanel() {
	return renderWithProviders(BrandingPanel, { props: { client: makeClient() } });
}

describe('image de marque — chargement', () => {
	it('affiche le chargement puis la configuration du serveur', async () => {
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(
					branding({
						LoginDisclaimer: 'Bienvenue sur guinness',
						CustomCss: '.login-page { color: red; }',
						SplashscreenEnabled: true
					})
				)
			)
		);

		const view = await renderPanel();
		expect(view.getByRole('status', { name: 'Chargement…' })).toBeInTheDocument();

		const toggle = await view.findByLabelText("Activer l'image de l'écran de démarrage");
		expect(toggle).toBeChecked();
		expect(view.getByLabelText("Avertissement sur la page d'accueil")).toHaveValue('Bienvenue sur guinness');
		expect(view.getByLabelText('Code CSS personnalisé')).toHaveValue(
			'.login-page { color: red; }'
		);
		expect(view.getByTestId('branding-splashscreen')).toHaveAttribute(
			'src',
			expect.stringContaining('/Branding/Splashscreen?t=')
		);
	});

	it('affiche une erreur avec reprise quand le chargement échoue', async () => {
		let attempts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () => {
				attempts += 1;
				if (attempts === 1) return new HttpResponse(null, { status: 500 });
				return HttpResponse.json(branding());
			})
		);

		const view = await renderPanel();
		expect(await view.findByText('Échec du chargement des paramètres de personnalisation')).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Réessayer' }));
		await waitFor(() =>
			expect(view.getByLabelText("Activer l'image de l'écran de démarrage")).not.toBeChecked()
		);
	});
});

describe('image de marque — activation du splashscreen', () => {
	it('enregistre immédiatement le commutateur', async () => {
		let posts = 0;
		let body: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(branding({ LoginDisclaimer: 'Note', CustomCss: '.a{}' }))
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/branding`, async ({ request }) => {
				posts += 1;
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		await fireEvent.click(await view.findByLabelText("Activer l'image de l'écran de démarrage"));

		await waitFor(() => expect(posts).toBe(1));
		expect(body).toEqual({
			LoginDisclaimer: 'Note',
			CustomCss: '.a{}',
			SplashscreenEnabled: true
		});
		expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument();
	});
});

describe('image de marque — upload', () => {
	it('refuse un fichier qui n’est pas une image', async () => {
		let posts = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(branding({ SplashscreenEnabled: true }))
			),
			http.post(`${JELLYFIN_ORIGIN}/Branding/Splashscreen`, () => {
				posts += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const input = (await view.findByTestId('branding-file')) as HTMLInputElement;
		const file = new File(['texte'], 'note.txt', { type: 'text/plain' });

		await fireEvent.change(input, { target: { files: [file] } });

		expect(view.getByText('Choisissez un fichier image.')).toBeInTheDocument();
		expect(posts).toBe(0);
	});

	it('envoie l’image en base64 et renouvelle l’URL d’aperçu', async () => {
		let body = '';
		let contentType: string | null = null;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(branding({ SplashscreenEnabled: true }))
			),
			http.post(`${JELLYFIN_ORIGIN}/Branding/Splashscreen`, async ({ request }) => {
				body = await request.text();
				contentType = request.headers.get('content-type');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const image = await view.findByTestId('branding-splashscreen');
		const before = image.getAttribute('src');
		const input = (await view.findByTestId('branding-file')) as HTMLInputElement;
		const file = new File(['bonjour'], 'splash.png', { type: 'image/png' });

		await fireEvent.change(input, { target: { files: [file] } });

		await waitFor(() => expect(body).toBe('Ym9uam91cg=='));
		expect(contentType ?? '').toBe('image/png');
		await waitFor(() =>
			expect(view.getByTestId('branding-splashscreen').getAttribute('src')).not.toBe(before)
		);
	});
});

describe('image de marque — suppression', () => {
	it('demande confirmation, puis supprime et renouvelle l’URL', async () => {
		let deletes = 0;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(branding({ SplashscreenEnabled: true }))
			),
			http.delete(`${JELLYFIN_ORIGIN}/Branding/Splashscreen`, () => {
				deletes += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();
		const image = await view.findByTestId('branding-splashscreen');
		const before = image.getAttribute('src');

		await fireEvent.click(view.getByRole('button', { name: "Supprimer l'image personnalisée" }));
		expect(view.getByRole('dialog', { name: 'Supprimer l’image de connexion ?' })).toBeInTheDocument();

		await fireEvent.click(view.getByRole('button', { name: 'Annuler' }));
		expect(deletes).toBe(0);

		await fireEvent.click(view.getByRole('button', { name: "Supprimer l'image personnalisée" }));
		await fireEvent.click(view.getByRole('button', { name: 'Supprimer l’image' }));

		await waitFor(() => expect(deletes).toBe(1));
		await waitFor(() =>
			expect(view.getByTestId('branding-splashscreen').getAttribute('src')).not.toBe(before)
		);
	});
});

describe('image de marque — réglages texte', () => {
	it('enregistre l’avis et le CSS avec l’état du splashscreen', async () => {
		let body: unknown;
		server.use(
			http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () =>
				HttpResponse.json(branding({ SplashscreenEnabled: true }))
			),
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/branding`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const view = await renderPanel();

		await fireEvent.input(await view.findByLabelText("Avertissement sur la page d'accueil"), {
			target: { value: 'Bienvenue sur guinness' }
		});
		await fireEvent.input(view.getByLabelText('Code CSS personnalisé'), {
			target: { value: '.login-page { --brand: red; }' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() =>
			expect(body).toEqual({
				LoginDisclaimer: 'Bienvenue sur guinness',
				CustomCss: '.login-page { --brand: red; }',
				SplashscreenEnabled: true
			})
		);
		expect(view.getByText('Paramètres enregistrés.')).toBeInTheDocument();
	});
});
