/**
 * Résolution du client API de la page paroles (#48).
 *
 * Même règle que les autres écrans utilisateur : un `client` injecté gagne
 * (tests), sinon le client est reconstruit depuis les credentials du serveur
 * courant. La page ne crée aucun média : elle lit la session audio existante.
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
import { getSessionStore } from '#lib/session/session.svelte.js';

export function resolveLyricsClient(
	client: JellyfinApiClient | null | undefined = undefined,
	storage?: StorageLike | null
): JellyfinApiClient | null {
	if (client !== undefined) return client;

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
