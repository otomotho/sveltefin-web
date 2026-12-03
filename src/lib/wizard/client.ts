/**
 * Client API de l'assistant : le serveur mémorisé, sans jeton.
 *
 * Les endpoints `Startup/*` sont publics tant que l'assistant n'est pas
 * terminé. Le client reste celui de toute l'application (même pipeline HTTP,
 * même `deviceId`) ; seul le jeton est absent.
 */

import { createJellyfinApiClient, type JellyfinApiClient } from '../api/index.js';
import {
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	type StorageLike
} from '../connection/index.js';
import { DEVICE_NAME, readDeviceId } from '../session/device.js';

export function createWizardClient(
	storage: StorageLike | null = defaultStorage()
): JellyfinApiClient | null {
	const credentials = readCredentials(storage);
	const server = getLastUsedServer(credentials);
	if (!server) return null;

	const baseUrl = getServerAddress(server);
	if (!baseUrl) return null;

	return createJellyfinApiClient({
		baseUrl,
		deviceInfo: { id: readDeviceId(storage), name: DEVICE_NAME }
	});
}
