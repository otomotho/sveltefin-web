import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';
import { tick } from 'svelte';

import PluginConfigurationPage from '#lib/dashboard/plugins/PluginConfigurationPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';

setupJellyfinApi();

const BASE = 'http://jellyfin.test/web/';
const PAGE = `${BASE}configurationpage`;

function resolution(hash: string): MatchedResolution {
	const resolved = resolveLocation(hash);
	if (resolved.kind !== 'route') throw new Error(`route attendue pour ${hash}`);
	return resolved;
}

async function settle(): Promise<void> {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
	window.innerWidth = 1024;
});

describe('page de configuration d’un plugin (iframe serveur)', () => {
	it('charge l’iframe à l’URL exacte, jamais une page réimplémentée', async () => {
		server.use(
			http.get(PAGE, () =>
				HttpResponse.html(
					'<!DOCTYPE html><html><body><div class="configPage">AudioDb</div></body></html>'
				)
			)
		);
		window.innerWidth = 1440;

		const view = render(PluginConfigurationPage, {
			props: { resolution: resolution('#/configurationpage?name=AudioDb'), base: BASE }
		});
		await settle();

		const frame = await view.findByTitle('Configuration du plugin');
		expect(frame.tagName).toBe('IFRAME');
		expect(frame).toHaveAttribute('src', `${PAGE}?name=AudioDb`);
	});

	it('affiche un message quand le serveur ne fournit pas la page (404)', async () => {
		server.use(http.get(PAGE, () => new HttpResponse(null, { status: 404 })));
		window.innerWidth = 1440;

		const view = render(PluginConfigurationPage, {
			props: { resolution: resolution('#/configurationpage?name=Inconnu'), base: BASE }
		});
		await settle();

		expect(
			await view.findByText('Le serveur ne fournit pas de page de configuration pour ce plugin.')
		).toBeInTheDocument();
		expect(view.queryByTitle('Configuration du plugin')).not.toBeInTheDocument();
	});

	it('affiche un message quand la page est injoignable', async () => {
		server.use(http.get(PAGE, () => new HttpResponse(null, { status: 500 })));
		window.innerWidth = 1440;

		const view = render(PluginConfigurationPage, {
			props: { resolution: resolution('#/configurationpage?name=AudioDb'), base: BASE }
		});
		await settle();

		expect(
			await view.findByText('La page de configuration n’a pas pu être chargée.')
		).toBeInTheDocument();
	});

	it('sans nom de page, affiche le même message qu’un 404', async () => {
		window.innerWidth = 1440;

		const view = render(PluginConfigurationPage, {
			props: { resolution: resolution('#/configurationpage'), base: BASE }
		});
		await settle();

		expect(
			await view.findByText('Le serveur ne fournit pas de page de configuration pour ce plugin.')
		).toBeInTheDocument();
	});
});
