import { fireEvent, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { http, HttpResponse } from 'msw';

import {
	ConnectionMode,
	readCredentials,
	writeCredentials,
	type StoredServer
} from '#lib/connection/index.js';
import SelectServerPage from '#lib/servers/SelectServerPage.svelte';
import { memoryStorage } from '../helpers/memory-storage';
import { server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

// Découverte neutre : aucun fichier `config.json`, aucun pont natif. Les tests qui
// exercent la détection injectent leur propre `configLoader`.
const NO_DISCOVERY = {
	configLoader: () => [],
	nativeCandidates: () => []
};

function storedServer(id: string, name: string, accessed: number): StoredServer {
	return {
		Id: id,
		Name: name,
		ManualAddress: `https://${name.toLowerCase()}.test`,
		LastConnectionMode: ConnectionMode.Manual,
		DateLastAccessed: accessed
	};
}

function renderSelectServer(
	servers: StoredServer[] = [],
	options: { resolveOptions?: Record<string, unknown> } = {}
) {
	const storage = memoryStorage();
	writeCredentials({ Servers: servers }, storage);
	const navigations: string[] = [];

	return renderWithProviders(SelectServerPage, {
		props: {
			storage,
			navigate: (hash: string) => navigations.push(hash),
			resolveOptions: options.resolveOptions ?? NO_DISCOVERY
		}
	}).then((view) => ({ view, storage, navigations }));
}

describe('sélection de serveur — liste', () => {
	it('affiche les serveurs connus, du plus récent au plus ancien, et signale le courant', async () => {
		const { view } = await renderSelectServer([
			storedServer('id-alpha', 'Alpha', 10),
			storedServer('id-beta', 'Beta', 50)
		]);

		expect(await view.findByRole('heading', { level: 1, name: 'Sélectionnez un serveur' })).toBeInTheDocument();

		const cards = await view.findAllByTestId('server-card');
		expect(cards).toHaveLength(2);
		expect(cards[0]).toHaveTextContent('Beta');
		expect(cards[1]).toHaveTextContent('Alpha');

		// Le serveur au `DateLastAccessed` le plus récent est le courant.
		expect(cards[0]).toHaveTextContent('Serveur actuel');
		expect(cards[1]).not.toHaveTextContent('Serveur actuel');
	});

	it('détecte un serveur déclaré par config.json sans le mémoriser (le courant ne bouge pas)', async () => {
		server.use(
			http.get('https://detected.test/System/Info/Public', () =>
				HttpResponse.json({
					Id: 'id-detected',
					ServerName: 'Détecté',
					Version: '10.11.6'
				})
			)
		);

		const { view, storage } = await renderSelectServer([], {
			resolveOptions: {
				configLoader: () => [
					{
						source: 'config',
						url: 'https://detected.test',
						mode: ConnectionMode.Manual,
						manualAddressOnly: true
					}
				],
				nativeCandidates: () => []
			}
		});

		expect(await view.findByText('Détecté')).toBeInTheDocument();
		// La découverte ne réécrit pas `jellyfin_credentials` : `DateLastAccessed`
		// pilote la cible de connexion, elle ne doit pas changer en visitant l'écran.
		expect(readCredentials(storage).Servers).toEqual([]);
	});

	it('liste le serveur qui sert le document quand le client est monté sous /web', async () => {
		const origin = 'http://maison.test';
		server.use(
			http.get(`${origin}/System/Info/Public`, () =>
				HttpResponse.json({ Id: 'id-origin', ServerName: 'Maison', Version: '10.11.6' })
			)
		);

		const { view, storage } = await renderSelectServer([], {
			resolveOptions: { ...NO_DISCOVERY, sameOrigin: origin }
		});

		expect(await view.findByText('Maison')).toBeInTheDocument();
		// La découverte ne mémorise pas : c'est un candidat, pas une sélection.
		expect(readCredentials(storage).Servers).toEqual([]);
	});

	it('affiche un état vide explicite avec l’action d’ajout', async () => {
		const { view } = await renderSelectServer([]);

		expect(
			await view.findByText(/aucun serveur n’a été trouvé|aucun serveur n'a été trouvé/i)
		).toBeInTheDocument();
		expect(view.getByRole('link', { name: 'Ajouter un serveur' })).toHaveAttribute(
			'href',
			'#/addserver'
		);
	});

	it('une découverte en échec ne masque pas les serveurs déjà connus', async () => {
		const { view } = await renderSelectServer([storedServer('id-alpha', 'Alpha', 10)], {
			resolveOptions: {
				configLoader: () => {
					throw new Error('config.json illisible');
				},
				nativeCandidates: () => []
			}
		});

		expect(await view.findByText('Alpha')).toBeInTheDocument();
	});
});

describe('sélection de serveur — actions', () => {
	it('sélectionne un serveur : met à jour le mode et navigue vers la connexion', async () => {
		const { view, storage, navigations } = await renderSelectServer([
			storedServer('id-alpha', 'Alpha', 10),
			storedServer('id-beta', 'Beta', 50)
		]);

		await fireEvent.click(await view.findByRole('button', { name: 'Se connecter à Alpha' }));

		await waitFor(() => expect(navigations).toEqual(['#/login?serverid=id-alpha']));
		await waitFor(() => {
			const credentials = readCredentials(storage);
			const alpha = credentials.Servers.find((entry) => entry.Id === 'id-alpha');
			const beta = credentials.Servers.find((entry) => entry.Id === 'id-beta');
			expect(alpha?.LastConnectionMode).toBe(ConnectionMode.Manual);
			expect(alpha?.DateLastAccessed ?? 0).toBeGreaterThan(beta?.DateLastAccessed ?? 0);
		});
	});

	it('supprime un serveur après confirmation, sans toucher aux autres', async () => {
		const { view, storage } = await renderSelectServer([
			storedServer('id-alpha', 'Alpha', 10),
			storedServer('id-beta', 'Beta', 50)
		]);

		await fireEvent.click(await view.findByRole('button', { name: 'Supprimer Alpha' }));
		// Rien n'est supprimé avant la confirmation explicite.
		expect(readCredentials(storage).Servers).toHaveLength(2);

		await fireEvent.click(view.getByRole('button', { name: 'Confirmer la suppression' }));

		await waitFor(() =>
			expect(readCredentials(storage).Servers.map((entry) => entry.Id)).toEqual(['id-beta'])
		);
		expect(view.queryByText('Alpha')).not.toBeInTheDocument();
		expect(view.getByText('Beta')).toBeInTheDocument();
	});

	it('annuler la suppression laisse le serveur en place', async () => {
		const { view, storage } = await renderSelectServer([storedServer('id-alpha', 'Alpha', 10)]);

		await fireEvent.click(await view.findByRole('button', { name: 'Supprimer Alpha' }));
		await fireEvent.click(view.getByRole('button', { name: 'Annuler' }));

		expect(view.getByText('Alpha')).toBeInTheDocument();
		expect(readCredentials(storage).Servers).toHaveLength(1);
	});
});
