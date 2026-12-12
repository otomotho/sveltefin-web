/**
 * Client API public des écrans de récupération de mot de passe.
 *
 * `POST /Users/ForgotPassword` et `/Users/ForgotPassword/Pin` sont ouverts
 * sans jeton (l'utilisateur n'est justement pas connecté) : on réutilise le
 * dernier serveur connu des credentials, comme `LoginPage` pour le branding.
 * Aucun écran de ce dossier ne crée de client authentifié.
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

export interface ForgotPasswordClientOptions {
	readonly storage?: StorageLike | null;
	/** Délai par requête (ms) ; court, l'écran doit rendre la main. */
	readonly timeoutMs?: number;
}

/**
 * Client public du dernier serveur utilisé, `null` sans adresse connue.
 * L'appelant affiche alors le lien « ajouter un serveur » de la connexion.
 */
export function resolveForgotPasswordClient(
	options: ForgotPasswordClientOptions = {}
): JellyfinApiClient | null {
	const storage = options.storage === undefined ? defaultStorage() : options.storage;
	const server = getLastUsedServer(readCredentials(storage));
	const baseUrl = server ? getServerAddress(server) : undefined;

	if (!baseUrl) return null;

	return createJellyfinApiClient({
		baseUrl,
		deviceInfo: { id: readDeviceId(storage), name: DEVICE_NAME },
		// L'écran public ne réessaie pas : l'utilisateur voit l'erreur et
		// re-soumet lui-même (même politique que la connexion).
		retry: { maxRetries: 0, delayMs: 0 },
		timeoutMs: options.timeoutMs ?? 10_000
	});
}
