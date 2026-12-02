import { normalizeAddress } from './address.js';
import type { Credentials, StoredServer } from './types.js';

/** Clé exacte lue et écrite par `jellyfin-apiclient` (`credentials.js`). */
export const CREDENTIALS_STORAGE_KEY = 'jellyfin_credentials';

export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export function defaultStorage(): StorageLike | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredServer(value: unknown): value is StoredServer {
	return isRecord(value) && typeof value.Id === 'string' && value.Id.length > 0;
}

/**
 * Lit `jellyfin_credentials` de façon tolérante : clé absente, JSON corrompu,
 * `Servers` non tableau — on rend une liste vide sans jeter et **sans réécrire**
 * le stockage (une migration ne doit pas effacer ce qu'elle ne comprend pas).
 * Les clés inconnues du blob sont conservées.
 */
export function readCredentials(storage: StorageLike | null = defaultStorage()): Credentials {
	if (!storage) return { Servers: [] };

	let raw: string | null;
	try {
		raw = storage.getItem(CREDENTIALS_STORAGE_KEY);
	} catch {
		return { Servers: [] };
	}

	if (!raw) return { Servers: [] };

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { Servers: [] };
	}

	if (!isRecord(parsed)) return { Servers: [] };

	const servers = Array.isArray(parsed.Servers) ? parsed.Servers.filter(isStoredServer) : [];
	return { ...parsed, Servers: servers };
}

/** Écrit le blob au format de la référence (mêmes clés, même forme). */
export function writeCredentials(
	credentials: Credentials,
	storage: StorageLike | null = defaultStorage()
): void {
	if (!storage) return;

	storage.setItem(
		CREDENTIALS_STORAGE_KEY,
		JSON.stringify({ ...credentials, Servers: credentials.Servers })
	);
}

/**
 * Fusionne un serveur dans la liste, avec les règles de `Credentials.addOrUpdateServer` :
 * - un jeton absent n'efface pas l'ancien ;
 * - `DateLastAccessed` ne recule jamais ;
 * - les adresses/noms fournis remplacent les anciens.
 *
 * Comme la référence, la liste est mutée et le serveur retenu est retourné.
 */
export function addOrUpdateServer(list: StoredServer[], server: StoredServer): StoredServer {
	if (!server.Id) {
		throw new Error('Server.Id ne peut pas être vide');
	}

	const existing = list.find((entry) => entry.Id === server.Id);
	if (!existing) {
		list.push(server);
		return server;
	}

	existing.DateLastAccessed = Math.max(
		existing.DateLastAccessed ?? 0,
		server.DateLastAccessed ?? 0
	);

	if (server.UserLinkType !== undefined) existing.UserLinkType = server.UserLinkType;

	if (server.AccessToken) {
		existing.AccessToken = server.AccessToken;
		existing.UserId = server.UserId;
	}
	if (server.ExchangeToken) existing.ExchangeToken = server.ExchangeToken;
	if (server.RemoteAddress) existing.RemoteAddress = server.RemoteAddress;
	if (server.ManualAddress) existing.ManualAddress = server.ManualAddress;
	if (server.LocalAddress) existing.LocalAddress = server.LocalAddress;
	if (server.Name) existing.Name = server.Name;
	if (server.LastConnectionMode !== undefined)
		existing.LastConnectionMode = server.LastConnectionMode;
	if (server.ConnectServerId) existing.ConnectServerId = server.ConnectServerId;
	if (server.manualAddressOnly !== undefined) existing.manualAddressOnly = server.manualAddressOnly;

	return existing;
}

/**
 * Horodatage strictement postérieur au dernier accès connu.
 *
 * Deux résolutions dans la même milliseconde ne doivent pas laisser
 * `getLastUsedServer` choisir l'ancien serveur : l'accès le plus récent gagne.
 */
function nextAccessedAt(servers: readonly StoredServer[], now: number): number {
	const latest = servers.reduce((max, server) => Math.max(max, server.DateLastAccessed ?? 0), 0);

	return Math.max(now, latest + 1);
}

function addressKey(address: string | undefined): string | null {
	if (!address) return null;

	return normalizeAddress(address).toLowerCase();
}

function matchesAddress(server: StoredServer, addresses: StoredServer): boolean {
	const stored = [server.ManualAddress, server.LocalAddress, server.RemoteAddress]
		.map(addressKey)
		.filter((key): key is string => key !== null);
	if (stored.length === 0) return false;

	const incoming = [addresses.ManualAddress, addresses.LocalAddress, addresses.RemoteAddress]
		.map(addressKey)
		.filter((key): key is string => key !== null);

	return incoming.some((key) => stored.includes(key));
}

/**
 * Mémorise un serveur validé. Cherche d'abord par `Id`, puis par adresse (un
 * serveur réinstallé garde son entrée mais perd sa session : l'Id a changé).
 */
export function saveServer(
	server: StoredServer,
	storage: StorageLike | null = defaultStorage(),
	now: number = Date.now()
): StoredServer {
	const credentials = readCredentials(storage);
	const list = credentials.Servers;
	const accessedAt = nextAccessedAt(list, now);

	const existingById = list.find((entry) => entry.Id === server.Id);
	const existing = existingById ?? list.find((entry) => matchesAddress(entry, server));

	if (!existing) {
		const created = { ...server, DateLastAccessed: accessedAt };
		list.push(created);
		writeCredentials({ ...credentials, Servers: list }, storage);
		return created;
	}

	const idChanged = existing.Id !== server.Id;
	const merged: StoredServer = {
		...existing,
		...server,
		Id: server.Id,
		DateLastAccessed: accessedAt
	};

	if (idChanged) {
		// Une autre installation répond à cette adresse : le jeton ne vaut plus rien.
		delete merged.AccessToken;
		delete merged.UserId;
	}

	const index = list.indexOf(existing);
	list[index] = merged;
	writeCredentials({ ...credentials, Servers: list }, storage);

	return merged;
}

/** Supprime un serveur sans toucher aux autres ni aux clés racine. */
export function removeServer(
	serverId: string,
	storage: StorageLike | null = defaultStorage()
): Credentials {
	const credentials = readCredentials(storage);
	const servers = credentials.Servers.filter((server) => server.Id !== serverId);

	writeCredentials({ ...credentials, Servers: servers }, storage);

	return { ...credentials, Servers: servers };
}

/**
 * Bascule le serveur courant : met à jour son mode et sa date d'accès, sans
 * relire ni réécrire les credentials des autres.
 */
export function switchServer(
	serverId: string,
	mode: StoredServer['LastConnectionMode'],
	storage: StorageLike | null = defaultStorage(),
	now: number = Date.now()
): Credentials {
	const credentials = readCredentials(storage);
	const index = credentials.Servers.findIndex((server) => server.Id === serverId);
	if (index === -1) {
		throw new Error(`Serveur inconnu : ${serverId}`);
	}

	const servers = credentials.Servers.slice();
	servers[index] = {
		...servers[index],
		LastConnectionMode: mode,
		DateLastAccessed: nextAccessedAt(credentials.Servers, now)
	};

	writeCredentials({ ...credentials, Servers: servers }, storage);

	return { ...credentials, Servers: servers };
}

/** Serveur utilisé le plus récemment, sans muter la liste (la référence triait en place). */
export function getLastUsedServer(credentials: Credentials): StoredServer | null {
	let latest: StoredServer | null = null;

	for (const server of credentials.Servers) {
		if (!latest || (server.DateLastAccessed ?? 0) > (latest.DateLastAccessed ?? 0)) {
			latest = server;
		}
	}

	return latest;
}
