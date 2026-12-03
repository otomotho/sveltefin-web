/**
 * Client API des écrans plugins (#60).
 *
 * Même résolution que les autres écrans : la session fournit le serveur courant,
 * les credentials persistés fournissent l'adresse et le jeton. Les tests
 * injectent un client par prop ; la classe `PluginsStore` ne connaît que
 * l'interface restreinte `PluginsApi`.
 */
import { createJellyfinApiClient, type JellyfinApiClient } from '#lib/api/index.js';
import {
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	type StorageLike
} from '#lib/connection/index.js';
import { DEVICE_NAME } from '#lib/session/device.js';
import type { SessionStore } from '#lib/session/session.svelte.js';

export function resolvePluginsClient(
	session: SessionStore,
	storage: StorageLike | null | undefined
): JellyfinApiClient | null {
	const storageLike = storage === undefined ? defaultStorage() : storage;
	if (!storageLike) return null;

	const credentials = readCredentials(storageLike);
	const server =
		(session.serverId
			? credentials.Servers.find((entry) => entry.Id === session.serverId)
			: undefined) ?? getLastUsedServer(credentials);
	const baseUrl = server ? getServerAddress(server) : undefined;

	if (!server?.AccessToken || !baseUrl) return null;

	return createJellyfinApiClient({
		baseUrl,
		accessToken: server.AccessToken,
		deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
	});
}
