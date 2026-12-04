import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	createJellyfinApiClient,
	type ApiTraceEntry,
	type BrandingOptionsDto
} from '#lib/api/index.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const OPTIONS: BrandingOptionsDto = {
	LoginDisclaimer: 'Bienvenue sur guinness',
	CustomCss: '.login-page { --brand: #ff8800; }',
	SplashscreenEnabled: true
};

interface Harness {
	readonly client: ReturnType<typeof createJellyfinApiClient>;
	readonly traces: ApiTraceEntry[];
}

function createHarness(): Harness {
	const traces: ApiTraceEntry[] = [];
	const client = createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'branding-api-token',
		clientInfo: { name: 'sveltefin-web', version: '0.0.0-test' },
		deviceInfo: { id: 'branding-api-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 },
		trace: (entry) => traces.push(entry)
	});

	return { client, traces };
}

describe('client API — image de marque', () => {
	it('lit /Branding/Configuration et trace l’appel', async () => {
		server.use(http.get(`${JELLYFIN_ORIGIN}/Branding/Configuration`, () => HttpResponse.json(OPTIONS)));

		const { client, traces } = createHarness();
		const result = await client.getBrandingOptions();

		expect(result).toEqual(OPTIONS);
		expect(traces).toMatchObject([
			{ method: 'GET', path: '/Branding/Configuration', query: {}, status: 200 }
		]);
	});

	it('enregistre la configuration nommée « branding »', async () => {
		let body: unknown;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/System/Configuration/branding`, async ({ request }) => {
				body = await request.json();
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.updateBrandingOptions(OPTIONS);

		expect(body).toEqual(OPTIONS);
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/System/Configuration/branding', status: 204 }
		]);
	});

	it('envoie le splashscreen en base64 avec son type MIME', async () => {
		let body = '';
		let contentType: string | null = null;
		server.use(
			http.post(`${JELLYFIN_ORIGIN}/Branding/Splashscreen`, async ({ request }) => {
				body = await request.text();
				contentType = request.headers.get('content-type');
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.uploadSplashscreen('iVBORw0KGgo=', 'image/png');

		expect(body).toBe('iVBORw0KGgo=');
		expect(contentType ?? '').toBe('image/png');
		expect(traces).toMatchObject([
			{ method: 'POST', path: '/Branding/Splashscreen', status: 204 }
		]);
	});

	it('supprime le splashscreen personnalisé', async () => {
		let called = 0;
		server.use(
			http.delete(`${JELLYFIN_ORIGIN}/Branding/Splashscreen`, () => {
				called += 1;
				return new HttpResponse(null, { status: 204 });
			})
		);

		const { client, traces } = createHarness();
		await client.deleteSplashscreen();

		expect(called).toBe(1);
		expect(traces).toMatchObject([
			{ method: 'DELETE', path: '/Branding/Splashscreen', status: 204 }
		]);
	});
});
