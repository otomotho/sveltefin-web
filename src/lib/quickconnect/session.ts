import type { AuthenticationResult } from '#lib/api/index.js';
import {
	addOrUpdateServer,
	readCredentials,
	saveServer,
	writeCredentials,
	type StorageLike,
	type StoredServer
} from '#lib/connection/index.js';

/**
 * Mémorise la session obtenue par connexion rapide, au même format que le login
 * (#51) : `AccessToken` et `UserId` sur l'entrée du serveur, puis
 * `session.restore()` revalide le jeton et publie l'utilisateur.
 *
 * `saveServer` efface le jeton quand l'`Id` change (serveur réinstallé à la même
 * adresse). Un échange qui vient d'aboutir est autoritaire : on réécrit alors le
 * jeton sur l'entrée fusionnée, comme `SessionStore.login`.
 */
export function rememberQuickConnectSession(
	server: StoredServer,
	result: AuthenticationResult,
	storage: StorageLike | null,
	now: number = Date.now()
): string | null {
	const token = result.AccessToken;
	const userId = result.User?.Id;

	if (!token || typeof userId !== 'string' || userId.length === 0) return null;

	const saved = saveServer(
		{
			...server,
			Id: result.ServerId || server.Id,
			AccessToken: token,
			UserId: userId
		},
		storage,
		now
	);

	if (saved.AccessToken !== token || saved.UserId !== userId) {
		const credentials = readCredentials(storage);
		addOrUpdateServer(credentials.Servers, {
			Id: saved.Id,
			AccessToken: token,
			UserId: userId,
			DateLastAccessed: saved.DateLastAccessed
		});
		writeCredentials(credentials, storage);
	}

	return saved.Id;
}
