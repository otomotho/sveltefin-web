import { describe, expect, it } from 'bun:test';
import {
	ConnectionMode,
	candidateUrls,
	classifyAddress,
	getServerAddress,
	isLocalAddress,
	normalizeAddress,
	type StoredServer
} from '../../src/lib/connection/index.js';

describe('adresses — normalisation', () => {
	it('rogne les espaces et corrige la casse du protocole', () => {
		expect(normalizeAddress('  Http://10.0.0.2:8096/  ')).toBe('http://10.0.0.2:8096');
		expect(normalizeAddress('Https://jellyfin.example.tld')).toBe('https://jellyfin.example.tld');
	});

	it('laisse une adresse sans protocole telle quelle (hors espaces)', () => {
		expect(normalizeAddress(' guinness:8096 ')).toBe('guinness:8096');
	});

	it('retire un slash final sans toucher au chemin utile', () => {
		expect(normalizeAddress('http://host.test/jellyfin/')).toBe('http://host.test/jellyfin');
	});
});

describe('adresses — candidats de connexion', () => {
	it('essaie https puis http quand le protocole manque', () => {
		expect(candidateUrls('guinness:8096')).toEqual([
			'https://guinness:8096',
			'http://guinness:8096'
		]);
	});

	it('n’essaie qu’une URL quand le protocole est explicite', () => {
		expect(candidateUrls('http://guinness:8096')).toEqual(['http://guinness:8096']);
	});
});

describe('adresses — adresse d’un serveur mémorisé', () => {
	const base: StoredServer = {
		Id: 'id',
		LocalAddress: 'http://192.168.1.10:8096',
		ManualAddress: 'http://manual.test:8096',
		RemoteAddress: 'https://remote.test'
	};

	it('suit le mode de dernière connexion', () => {
		expect(getServerAddress({ ...base, LastConnectionMode: ConnectionMode.Local })).toBe(
			base.LocalAddress
		);
		expect(getServerAddress({ ...base, LastConnectionMode: ConnectionMode.Manual })).toBe(
			base.ManualAddress
		);
		expect(getServerAddress({ ...base, LastConnectionMode: ConnectionMode.Remote })).toBe(
			base.RemoteAddress
		);
	});

	it('retombe sur manuel, local puis distant sans mode connu', () => {
		expect(getServerAddress(base)).toBe(base.ManualAddress);
		expect(getServerAddress({ Id: 'id', LocalAddress: base.LocalAddress })).toBe(
			base.LocalAddress
		);
		expect(getServerAddress({ Id: 'id', RemoteAddress: base.RemoteAddress })).toBe(
			base.RemoteAddress
		);
		expect(getServerAddress({ Id: 'id' })).toBeUndefined();
	});
});

describe('adresses — locale ou publique', () => {
	it('reconnaît les plages privées, loopback et noms courts', () => {
		expect(isLocalAddress('http://10.50.20.25:8096')).toBe(true);
		expect(isLocalAddress('http://192.168.100.10:8096')).toBe(true);
		expect(isLocalAddress('http://172.16.5.4:8096')).toBe(true);
		expect(isLocalAddress('http://127.0.0.1:8096')).toBe(true);
		expect(isLocalAddress('http://guinness:8096')).toBe(true);
		expect(isLocalAddress('http://nas.local:8096')).toBe(true);
	});

	it('reconnaît une adresse publique', () => {
		expect(isLocalAddress('https://jellyfin.example.tld')).toBe(false);
		expect(isLocalAddress('http://172.32.0.1:8096')).toBe(false);
	});

	it('classe une adresse comme locale quand elle correspond au LocalAddress annoncé', () => {
		expect(
			classifyAddress('https://jellyfin.example.tld', {
				LocalAddress: 'http://jellyfin.example.tld'
			})
		).toBe('local');
		expect(
			classifyAddress('https://jellyfin.example.tld', {
				LocalAddress: 'http://10.0.0.2:8096'
			})
		).toBe('public');
		expect(classifyAddress('http://10.0.0.2:8096')).toBe('local');
	});
});
