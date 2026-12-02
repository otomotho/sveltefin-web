import { afterEach, describe, expect, it } from 'bun:test';
import {
	convertEndpointAddressToManualAddress,
	findNativeCandidates,
	readNativeShellBridge,
	type NativeShellBridge
} from '../../src/lib/connection/index.js';

interface MutableWindow {
	NativeShell?: NativeShellBridge;
}

const scope = window as unknown as MutableWindow;

afterEach(() => {
	delete scope.NativeShell;
});

describe('pont NativeShell — présence et absence', () => {
	it('ignore un hôte qui n’expose pas NativeShell', () => {
		expect(readNativeShellBridge()).toBeNull();
	});

	it('ignore un findServers qui n’est pas une fonction', async () => {
		scope.NativeShell = { findServers: 'non' as unknown as NativeShellBridge['findServers'] };

		expect(readNativeShellBridge()).toBeNull();
		await expect(findNativeCandidates(scope.NativeShell)).resolves.toEqual([]);
	});

	it('retourne une liste vide quand le pont n’a rien trouvé', async () => {
		const bridge: NativeShellBridge = { findServers: async () => [] };

		await expect(findNativeCandidates(bridge)).resolves.toEqual([]);
	});
});

describe('pont NativeShell — conversion des découvertes', () => {
	it('convertit EndpointAddress + port de Address en adresse manuelle', () => {
		expect(
			convertEndpointAddressToManualAddress({
				Address: 'http://192.168.1.10:8096',
				EndpointAddress: 'public.example.tld'
			})
		).toBe('public.example.tld:8096');

		expect(
			convertEndpointAddressToManualAddress({
				Address: 'http://192.168.1.10:8096',
				EndpointAddress: null
			})
		).toBeNull();
	});

	it('mappe les serveurs découverts dans l’ordre, avec leur mode de connexion', async () => {
		const bridge: NativeShellBridge = {
			findServers: async (timeout) => {
				expect(timeout).toBe(1000);
				return [
					{ Id: 'id-local', Name: 'guinness', Address: 'http://10.50.20.25:8096' },
					{
						Id: 'id-remote',
						Name: 'maison',
						Address: 'http://192.168.1.10:8096',
						EndpointAddress: 'jellyfin.example.tld'
					}
				];
			}
		};

		const candidates = await findNativeCandidates(bridge);

		expect(candidates).toEqual([
			{
				source: 'native',
				url: 'http://10.50.20.25:8096',
				id: 'id-local',
				name: 'guinness',
				mode: 0
			},
			{
				source: 'native',
				url: 'jellyfin.example.tld:8096',
				id: 'id-remote',
				name: 'maison',
				mode: 2
			}
		]);
	});

	it('remonte un rejet du pont (le résolveur le rend non bloquant)', async () => {
		const bridge: NativeShellBridge = {
			findServers: async () => {
				throw new Error('pont indisponible');
			}
		};

		await expect(findNativeCandidates(bridge)).rejects.toThrow('pont indisponible');
	});
});
