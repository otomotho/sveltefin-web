import { normalizeAddress } from './address.js';
import type { ServerCandidate } from './types.js';
import { ConnectionMode } from './types.js';

/** Forme renvoyée par les apps natives (`ServerDiscoveryInfo` du SDK). */
export interface NativeServerDiscovery {
	Address?: string;
	Id?: string;
	Name?: string;
	EndpointAddress?: string | null;
}

export interface NativeShellBridge {
	findServers?(timeout: number): Promise<NativeServerDiscovery[]>;
}

interface NativeShellScope {
	NativeShell?: NativeShellBridge;
}

/**
 * Unique point qui touche `window.NativeShell` : la découverte UDP n'existe pas
 * dans le client web, seule la coque native peut en fournir. Absent ou mal formé
 * ⇒ `null`, jamais d'exception.
 */
export function readNativeShellBridge(
	scope: unknown = typeof window !== 'undefined' ? window : globalThis
): NativeShellBridge | null {
	if (typeof scope !== 'object' || scope === null) return null;

	const bridge = (scope as NativeShellScope).NativeShell;
	if (typeof bridge !== 'object' || bridge === null) return null;

	return typeof bridge.findServers === 'function' ? bridge : null;
}

/**
 * Reproduit `convertEndpointAddressToManualAddress` de la référence : le nom
 * public (`EndpointAddress`) reçoit le port de l'adresse locale.
 */
export function convertEndpointAddressToManualAddress(info: NativeServerDiscovery): string | null {
	if (!info.Address || !info.EndpointAddress) return null;

	let address = info.EndpointAddress.split(':')[0];
	const parts = info.Address.split(':');

	if (parts.length > 1) {
		const portString = parts[parts.length - 1];
		if (!Number.isNaN(Number.parseInt(portString, 10))) {
			address += `:${portString}`;
		}
	}

	return normalizeAddress(address);
}

/**
 * Demande ses serveurs à la coque native. Un rejet est propagé : le résolveur
 * le transforme en source indisponible sans bloquer les autres sources.
 * Le timeout est passé à la coque, comme la référence (`findServers(1e3)`).
 */
export async function findNativeCandidates(
	bridge: NativeShellBridge | null,
	timeoutMs = 1000
): Promise<ServerCandidate[]> {
	if (!bridge || typeof bridge.findServers !== 'function') return [];

	const found = await bridge.findServers(timeoutMs);
	if (!Array.isArray(found)) return [];

	const candidates: ServerCandidate[] = [];
	for (const info of found) {
		if (!info || typeof info.Address !== 'string' || !info.Address.trim()) continue;

		const manual = convertEndpointAddressToManualAddress(info);
		candidates.push({
			source: 'native',
			url: manual ?? normalizeAddress(info.Address),
			...(typeof info.Id === 'string' && info.Id ? { id: info.Id } : {}),
			...(typeof info.Name === 'string' && info.Name ? { name: info.Name } : {}),
			mode: manual ? ConnectionMode.Manual : ConnectionMode.Local
		});
	}

	return candidates;
}
