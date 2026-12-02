import { beforeEach, describe, expect, it } from 'bun:test';
import {
	CREDENTIALS_STORAGE_KEY,
	addOrUpdateServer,
	getLastUsedServer,
	readCredentials,
	removeServer,
	saveServer,
	switchServer,
	writeCredentials,
	type Credentials,
	type StoredServer
} from '../../src/lib/connection/index.js';

const SERVER_A: StoredServer = {
	Id: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
	Name: 'guinness',
	AccessToken: 'token-alpha',
	UserId: 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f',
	ManualAddress: 'http://10.50.20.25:8096',
	LocalAddress: 'http://10.50.20.25:8096',
	RemoteAddress: 'https://jellyfin.example.tld',
	LastConnectionMode: 2,
	DateLastAccessed: 1_733_000_000_000,
	UserLinkType: 'LinkedUser',
	ExchangeToken: 'exchange-token',
	ConnectServerId: 'connect-server-1',
	manualAddressOnly: true,
	ExtraField: 'conserve-moi'
};

const SERVER_B: StoredServer = {
	Id: 'b1b2c3d4e5f60718293a4b5c6d7e8f90',
	Name: 'docker-host',
	AccessToken: 'token-beta',
	UserId: 'u-beta',
	ManualAddress: 'http://192.168.100.10:8096',
	LastConnectionMode: 2,
	DateLastAccessed: 1_732_000_000_000
};

/**
 * Fixture fidèle à ce qu'écrit `jellyfin-apiclient` (`credentials.js`) :
 * un objet JSON sous `jellyfin_credentials`, `Servers` en clé racine.
 * Les clés inconnues (`ExtraTopLevel`, `ExtraField`) ne doivent pas être perdues.
 */
function referenceFixture(): Credentials {
	return {
		Servers: [structuredClone(SERVER_A), structuredClone(SERVER_B)],
		ExtraTopLevel: { keep: true }
	};
}

function seed(credentials: Credentials): void {
	localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify(credentials));
}

beforeEach(() => {
	localStorage.clear();
});

describe('credentials de référence — lecture tolérante', () => {
	it('lit jellyfin_credentials sans perdre les champs inconnus', () => {
		const fixture = referenceFixture();
		seed(fixture);

		const credentials = readCredentials();

		expect(credentials).toEqual(fixture);
		expect(credentials.ExtraTopLevel).toEqual({ keep: true });
		expect(credentials.Servers[0].ExtraField).toBe('conserve-moi');
	});

	it('retourne une liste vide quand la clé est absente', () => {
		expect(readCredentials()).toEqual({ Servers: [] });
	});

	it('ignore un JSON invalide sans jeter et sans écraser le stockage', () => {
		localStorage.setItem(CREDENTIALS_STORAGE_KEY, '{ pas du json');

		expect(readCredentials()).toEqual({ Servers: [] });
		expect(localStorage.getItem(CREDENTIALS_STORAGE_KEY)).toBe('{ pas du json');
	});

	it('normalise un objet sans Servers ou avec un Servers non tableau', () => {
		localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify({ Other: 1 }));
		expect(readCredentials()).toEqual({ Servers: [], Other: 1 });

		localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify({ Servers: 'nope' }));
		expect(readCredentials()).toEqual({ Servers: [] });
	});

	it('conserve l’ordre JSON d’origine au round-trip écriture/lecture', () => {
		const fixture = referenceFixture();
		writeCredentials(fixture);

		expect(JSON.parse(localStorage.getItem(CREDENTIALS_STORAGE_KEY) ?? '')).toEqual(fixture);
		expect(readCredentials()).toEqual(fixture);
	});
});

describe('credentials — dernières utilisations', () => {
	it('choisit le serveur au DateLastAccessed le plus récent', () => {
		expect(getLastUsedServer(referenceFixture())?.Id).toBe(SERVER_A.Id);
	});

	it('retourne null sans serveur', () => {
		expect(getLastUsedServer({ Servers: [] })).toBeNull();
	});

	it('ne modifie pas l’ordre de la liste en choisissant le dernier utilisé', () => {
		const credentials = referenceFixture();
		const order = credentials.Servers.map((server) => server.Id);

		getLastUsedServer(credentials);

		expect(credentials.Servers.map((server) => server.Id)).toEqual(order);
	});
});

describe('credentials — ajout et mise à jour', () => {
	it('fusionne comme la référence : jeton absent ne l’efface pas', () => {
		const list = [structuredClone(SERVER_A)];

		addOrUpdateServer(list, {
			Id: SERVER_A.Id,
			Name: 'guinness-renamed',
			ManualAddress: 'http://10.50.20.25:8097',
			DateLastAccessed: 1_734_000_000_000
		});

		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			Id: SERVER_A.Id,
			Name: 'guinness-renamed',
			ManualAddress: 'http://10.50.20.25:8097',
			AccessToken: 'token-alpha',
			UserId: SERVER_A.UserId,
			ExtraField: 'conserve-moi',
			DateLastAccessed: 1_734_000_000_000
		});
	});

	it('adopte un nouveau jeton et l’userId quand ils sont fournis', () => {
		const list = [structuredClone(SERVER_A)];

		addOrUpdateServer(list, {
			Id: SERVER_A.Id,
			AccessToken: 'token-new',
			UserId: 'user-new'
		});

		expect(list[0].AccessToken).toBe('token-new');
		expect(list[0].UserId).toBe('user-new');
	});

	it('garde le DateLastAccessed le plus récent lors d’une mise à jour plus ancienne', () => {
		const list = [structuredClone(SERVER_A)];

		addOrUpdateServer(list, { Id: SERVER_A.Id, DateLastAccessed: 1_700_000_000_000 });

		expect(list[0].DateLastAccessed).toBe(SERVER_A.DateLastAccessed);
	});

	it('ajoute un serveur inconnu sans toucher aux autres', () => {
		const list = [structuredClone(SERVER_A)];
		const added = addOrUpdateServer(list, structuredClone(SERVER_B));

		expect(list).toHaveLength(2);
		expect(added.Id).toBe(SERVER_B.Id);
		expect(list[0]).toEqual(SERVER_A);
	});

	it('refuse un serveur sans Id, comme la référence', () => {
		expect(() => addOrUpdateServer([], { Name: 'sans-id' } as StoredServer)).toThrow(
			/Server.Id/
		);
	});
});

describe('credentials — saveServer', () => {
	it('persiste un nouveau serveur sous jellyfin_credentials', () => {
		const saved = saveServer(
			{
				Id: SERVER_B.Id,
				Name: 'docker-host',
				ManualAddress: SERVER_B.ManualAddress,
				LastConnectionMode: 2
			},
			localStorage,
			1_735_000_000_000
		);

		expect(saved.DateLastAccessed).toBe(1_735_000_000_000);
		expect(readCredentials().Servers).toEqual([saved]);
	});

	it('met à jour par Id en conservant le jeton existant', () => {
		seed(referenceFixture());

		saveServer(
			{
				Id: SERVER_A.Id,
				Name: 'guinness',
				ManualAddress: 'http://10.50.20.25:8096',
				LastConnectionMode: 0
			},
			localStorage,
			1_735_000_000_000
		);

		const stored = readCredentials().Servers.find((server) => server.Id === SERVER_A.Id);
		expect(stored).toMatchObject({
			AccessToken: 'token-alpha',
			UserId: SERVER_A.UserId,
			LastConnectionMode: 0,
			ExtraField: 'conserve-moi'
		});
	});

	it('retrouve un serveur par adresse et purge la session si son Id change', () => {
		seed(referenceFixture());

		saveServer(
			{
				Id: 'nouvel-id-apres-reinstallation',
				Name: 'guinness',
				ManualAddress: SERVER_A.ManualAddress
			},
			localStorage,
			1_735_000_000_000
		);

		const servers = readCredentials().Servers;
		expect(servers).toHaveLength(2);
		const stored = servers.find((server) => server.ManualAddress === SERVER_A.ManualAddress);
		expect(stored?.Id).toBe('nouvel-id-apres-reinstallation');
		expect(stored?.AccessToken).toBeUndefined();
		expect(stored?.UserId).toBeUndefined();
	});
});

describe('credentials — bascule et suppression', () => {
	it('bascule un serveur sans perdre les credentials des autres', () => {
		seed(referenceFixture());

		switchServer(SERVER_B.Id, 0, localStorage, 1_736_000_000_000);

		const servers = readCredentials().Servers;
		expect(servers.find((server) => server.Id === SERVER_B.Id)).toMatchObject({
			LastConnectionMode: 0,
			DateLastAccessed: 1_736_000_000_000
		});
		expect(servers.find((server) => server.Id === SERVER_A.Id)).toEqual(SERVER_A);
		expect(getLastUsedServer(readCredentials())?.Id).toBe(SERVER_B.Id);
	});

	it('refuse de basculer vers un serveur inconnu', () => {
		seed(referenceFixture());

		expect(() => switchServer('inconnu', 2, localStorage)).toThrow(/Serveur inconnu/);
	});

	it('supprime un serveur et laisse les autres et les clés racine intacts', () => {
		seed(referenceFixture());

		removeServer(SERVER_B.Id, localStorage);

		const credentials = readCredentials();
		expect(credentials.Servers).toEqual([SERVER_A]);
		expect(credentials.ExtraTopLevel).toEqual({ keep: true });
	});

	it('supprimer le dernier serveur laisse Servers vide', () => {
		seed({ Servers: [structuredClone(SERVER_B)] });

		removeServer(SERVER_B.Id, localStorage);

		expect(readCredentials()).toEqual({ Servers: [] });
	});
});
