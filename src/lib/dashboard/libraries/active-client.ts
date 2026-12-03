// Résolution du client API actif pour les écrans du dashboard.
//
// Les pages acceptent un client injecté (tests) et retombent sinon sur les
// credentials restaurés, comme les autres écrans. Le client est construit une
// seule fois par écran : un changement de session n'a pas à le reconstruire
// sous le rendu.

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

export function resolveActiveClient(
	client: JellyfinApiClient | null | undefined,
	storage: StorageLike | null | undefined = undefined
): JellyfinApiClient | null {
	if (client !== undefined) return client;

	const session = getSessionStore();
	const storageLike = storage === undefined ? defaultStorage() : storage;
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
