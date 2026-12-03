import { describe, expect, it } from 'bun:test';

import {
	applyNetworkSettings,
	encodePublishedServerUris,
	formatList,
	getPublishedServerUris,
	hasRestartPending,
	readNetworkSettings,
	splitString,
	validateNetworkSettings,
	type NetworkSettings
} from '#lib/dashboard/networking/settings.js';

function settings(overrides: Partial<NetworkSettings> = {}): NetworkSettings {
	return {
		...readNetworkSettings({
			InternalHttpPort: 8096,
			InternalHttpsPort: 8920,
			PublicHttpPort: 8096,
			PublicHttpsPort: 8920
		}),
		...overrides
	};
}

describe('configuration réseau — lecture', () => {
	it('reprend exactement les valeurs du serveur, y compris les listes', () => {
		const values = readNetworkSettings({
			BaseUrl: '/jellyfin',
			EnableHttps: true,
			RequireHttps: false,
			CertificatePath: '/etc/ssl/jellyfin.pfx',
			CertificatePassword: 'secret',
			InternalHttpPort: 8096,
			InternalHttpsPort: 8920,
			PublicHttpPort: 8096,
			PublicHttpsPort: 8920,
			AutoDiscovery: true,
			EnableIPv4: true,
			EnableIPv6: false,
			EnableRemoteAccess: true,
			LocalNetworkSubnets: ['192.168.1.0/24', '10.0.0.0/8'],
			LocalNetworkAddresses: ['192.168.1.10'],
			KnownProxies: ['192.168.1.2'],
			RemoteIPFilter: ['192.168.1.0/24'],
			IsRemoteIPFilterBlacklist: true,
			PublishedServerUriBySubnet: ['all=https://media.example.com']
		});

		expect(values).toEqual({
			baseUrl: '/jellyfin',
			enableHttps: true,
			requireHttps: false,
			certificatePath: '/etc/ssl/jellyfin.pfx',
			certificatePassword: 'secret',
			internalHttpPort: '8096',
			internalHttpsPort: '8920',
			publicHttpPort: '8096',
			publicHttpsPort: '8920',
			autoDiscovery: true,
			enableIPv4: true,
			enableIPv6: false,
			enableRemoteAccess: true,
			localNetworkSubnets: '192.168.1.0/24, 10.0.0.0/8',
			localNetworkAddresses: '192.168.1.10',
			knownProxies: '192.168.1.2',
			remoteIPFilter: '192.168.1.0/24',
			remoteIPFilterBlacklist: true,
			useSamePublishedUri: true,
			publishedServerUri: 'https://media.example.com',
			internalPublishedServerUri: '',
			externalPublishedServerUri: ''
		});
	});

	it('affiche des champs vides quand le serveur omet une valeur (comme la référence)', () => {
		const values = readNetworkSettings({});

		expect(values.internalHttpPort).toBe('');
		expect(values.baseUrl).toBe('');
		expect(values.certificatePath).toBe('');
		expect(values.useSamePublishedUri).toBe(true);
	});

	it('bascule sur les URI interne/externe quand elles sont séparées', () => {
		const values = readNetworkSettings({
			PublishedServerUriBySubnet: [
				'internal=http://lan.local:8096',
				'external=https://media.example.com'
			]
		});

		expect(values.useSamePublishedUri).toBe(false);
		expect(values.internalPublishedServerUri).toBe('http://lan.local:8096');
		expect(values.externalPublishedServerUri).toBe('https://media.example.com');
	});
});

describe('configuration réseau — écriture', () => {
	it('applique les champs du formulaire et préserve les options non exposées', () => {
		const loaded = {
			ServerName: 'guinness',
			IgnoreVirtualInterfaces: true,
			VirtualInterfaceNames: ['veth', 'docker'],
			EnablePublishedServerUriByRequest: true
		};
		const applied = applyNetworkSettings(
			loaded,
			settings({
				baseUrl: '/jellyfin',
				enableHttps: true,
				requireHttps: true,
				certificatePath: '/etc/ssl/jellyfin.pfx',
				certificatePassword: 'secret',
				internalHttpPort: '8097',
				internalHttpsPort: '8921',
				publicHttpPort: '8098',
				publicHttpsPort: '8922',
				autoDiscovery: false,
				enableIPv4: true,
				enableIPv6: false,
				enableRemoteAccess: false,
				localNetworkSubnets: '192.168.1.0/24, 10.0.0.0/8',
				localNetworkAddresses: '192.168.1.10',
				knownProxies: '192.168.1.2, proxy.local',
				remoteIPFilter: '192.168.1.0/24',
				remoteIPFilterBlacklist: true,
				useSamePublishedUri: false,
				internalPublishedServerUri: 'http://lan.local:8096',
				externalPublishedServerUri: 'https://media.example.com'
			})
		);

		expect(applied).toMatchObject({
			IgnoreVirtualInterfaces: true,
			VirtualInterfaceNames: ['veth', 'docker'],
			EnablePublishedServerUriByRequest: true,
			BaseUrl: '/jellyfin',
			EnableHttps: true,
			RequireHttps: true,
			CertificatePath: '/etc/ssl/jellyfin.pfx',
			CertificatePassword: 'secret',
			InternalHttpPort: 8097,
			InternalHttpsPort: 8921,
			PublicHttpPort: 8098,
			PublicHttpsPort: 8922,
			AutoDiscovery: false,
			EnableIPv4: true,
			EnableIPv6: false,
			EnableRemoteAccess: false,
			LocalNetworkSubnets: ['192.168.1.0/24', '10.0.0.0/8'],
			LocalNetworkAddresses: ['192.168.1.10'],
			KnownProxies: ['192.168.1.2', 'proxy.local'],
			RemoteIPFilter: ['192.168.1.0/24'],
			IsRemoteIPFilterBlacklist: true,
			PublishedServerUriBySubnet: [
				'internal=http://lan.local:8096',
				'external=https://media.example.com'
			]
		});
	});

	it('encode l’URI unique comme la référence (all=…)', () => {
		const applied = applyNetworkSettings(
			{},
			settings({ useSamePublishedUri: true, publishedServerUri: 'https://media.example.com' })
		);

		expect(applied.PublishedServerUriBySubnet).toEqual(['all=https://media.example.com']);
	});

	it('envoie un tableau vide quand aucune URI publiée n’est saisie', () => {
		const applied = applyNetworkSettings({}, settings({ useSamePublishedUri: true }));

		expect(applied.PublishedServerUriBySubnet).toEqual([]);
	});
});

describe('configuration réseau — validation', () => {
	it('accepte les quatre ports par défaut', () => {
		expect(validateNetworkSettings(settings())).toEqual([]);
	});

	it('refuse un port non numérique, nul ou hors bornes', () => {
		for (const port of ['', 'abc', '0', '65536', '-1', '80.5']) {
			const issues = validateNetworkSettings(settings({ internalHttpPort: port }));
			expect(issues).toContainEqual({ field: 'internalHttpPort', code: 'port' });
		}
	});

	it('accepte les bornes 1 et 65535', () => {
		expect(
			validateNetworkSettings(
				settings({
					internalHttpPort: '1',
					internalHttpsPort: '65535',
					publicHttpPort: '8096',
					publicHttpsPort: '8920'
				})
			)
		).toEqual([]);
	});

	it('refuse une URL de base qui ne commence pas par / ou finit par /', () => {
		for (const baseUrl of ['jellyfin', '/jellyfin/', '/a//b', '/with space', '/a?b', '/a#b']) {
			expect(validateNetworkSettings(settings({ baseUrl }))).toContainEqual({
				field: 'baseUrl',
				code: 'baseUrl'
			});
		}
	});

	it('accepte une URL de base vide ou valide', () => {
		expect(validateNetworkSettings(settings({ baseUrl: '' }))).toEqual([]);
		expect(validateNetworkSettings(settings({ baseUrl: '/jellyfin' }))).toEqual([]);
		expect(validateNetworkSettings(settings({ baseUrl: '/' }))).toEqual([]);
	});

	it('refuse un chemin de certificat relatif ou avec un saut de ligne', () => {
		for (const certificatePath of ['cert.pfx', './cert.pfx', '/etc/ssl/a\nb.pfx']) {
			expect(validateNetworkSettings(settings({ certificatePath }))).toContainEqual({
				field: 'certificatePath',
				code: 'certificatePath'
			});
		}
	});

	it('accepte un chemin de certificat vide, absolu Unix ou Windows', () => {
		expect(validateNetworkSettings(settings({ certificatePath: '' }))).toEqual([]);
		expect(validateNetworkSettings(settings({ certificatePath: '/etc/ssl/cert.pfx' }))).toEqual([]);
		expect(validateNetworkSettings(settings({ certificatePath: 'C:\\ssl\\cert.pfx' }))).toEqual([]);
	});

	it('signale un redémarrage dès qu’un champ réseau change', () => {
		const loaded = settings();

		expect(hasRestartPending(loaded, loaded)).toBe(false);
		expect(hasRestartPending({ ...loaded, internalHttpsPort: '8921' }, loaded)).toBe(true);
		expect(hasRestartPending({ ...loaded, requireHttps: true }, loaded)).toBe(true);
		expect(hasRestartPending({ ...loaded, knownProxies: '10.0.0.1' }, loaded)).toBe(true);
	});
});

describe('configuration réseau — utilitaires de la référence', () => {
	it('décode les URI publiées comme la référence', () => {
		expect(getPublishedServerUris(['https://media.example.com'])).toEqual({
			all: 'https://media.example.com'
		});
		expect(
			getPublishedServerUris(['internal=http://lan:8096', 'external=https://media.example.com'])
		).toEqual({
			internal: 'http://lan:8096',
			external: 'https://media.example.com'
		});
		expect(getPublishedServerUris(['unknown=value'])).toEqual({});
	});

	it('encode les URI publiées comme la référence', () => {
		expect(encodePublishedServerUris({ all: 'https://media.example.com' })).toEqual([
			'all=https://media.example.com'
		]);
		expect(encodePublishedServerUris({ internal: 'http://lan', external: 'https://wan' })).toEqual([
			'internal=http://lan',
			'external=https://wan'
		]);
		expect(encodePublishedServerUris({})).toEqual([]);
	});

	it('découpe et formate les listes séparées par des virgules', () => {
		expect(splitString(' a, b ,, c ')).toEqual(['a', 'b', 'c']);
		expect(splitString('')).toEqual([]);
		expect(splitString(undefined)).toEqual([]);
		expect(formatList(['a', 'b'])).toBe('a, b');
		expect(formatList([])).toBe('');
		expect(formatList(undefined)).toBe('');
	});
});
