/**
 * Résolution du client API pour les écrans d'administration des tâches.
 *
 * Même règle que les autres écrans : un `client` injecté gagne (tests), sinon on
 * reconstruit un client depuis les credentials du serveur courant. Aucun écran
 * ne touche `@jellyfin/sdk` ni `fetch` directement.
 */
import { createJellyfinApiClient, type JellyfinApiClient } from '../api/index.js';
import {
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	type StorageLike
} from '../connection/index.js';
import { DEVICE_NAME } from '../session/device.js';
import { getSessionStore } from '../session/session.svelte.js';

export function resolveTasksClient(storage?: StorageLike | null): JellyfinApiClient | null {
	const storageLike = storage === undefined ? defaultStorage() : storage;
	const session = getSessionStore();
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
