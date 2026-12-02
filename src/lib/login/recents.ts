import { readCredentials, writeCredentials, type StorageLike } from '../connection/credentials.js';
import type { StoredServer } from '../connection/types.js';

/**
 * Utilisateurs récents et préférence « se souvenir de moi ».
 *
 * Les deux vivent dans le blob `jellyfin_credentials`, comme le reste de la
 * mémoire de connexion : les serveurs et leurs jetons sont déjà là, et la
 * référence conserve ses préférences de connexion à côté. Aucune donnée
 * sensible n'est ajoutée : uniquement l'identifiant et le nom affichable.
 */

export interface RecentUser {
	readonly Id: string;
	readonly Name: string;
}

/** Clé racine ajoutée au blob ; `readCredentials` préserve les clés inconnues. */
export const RECENT_USERS_KEY = 'RecentUsers';

/** Clé de `appSettings` de la référence (`enableAutoLogin`, vrai par défaut). */
export const REMEMBER_ME_KEY = 'enableAutoLogin';

const MAX_RECENT_USERS = 6;

interface RecentUsersByServer {
	readonly [serverId: string]: readonly RecentUser[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRecentUser(value: unknown): value is RecentUser {
	return (
		isRecord(value) &&
		typeof value.Id === 'string' &&
		value.Id.length > 0 &&
		typeof value.Name === 'string' &&
		value.Name.trim().length > 0
	);
}

function recentUsersMap(storage: StorageLike | null): RecentUsersByServer {
	const raw = readCredentials(storage)[RECENT_USERS_KEY];
	if (!isRecord(raw)) return {};

	const entries: Record<string, readonly RecentUser[]> = {};
	for (const [serverId, value] of Object.entries(raw)) {
		if (!Array.isArray(value)) continue;
		entries[serverId] = value.filter(isRecentUser);
	}

	return entries;
}

/** Utilisateurs récents d'un serveur, du plus récent au plus ancien. */
export function readRecentUsers(
	serverId: string | undefined,
	storage: StorageLike | null
): readonly RecentUser[] {
	if (!serverId) return [];

	return recentUsersMap(storage)[serverId] ?? [];
}

/**
 * Mémorise un utilisateur après une authentification réussie : dédoublonné par
 * identifiant, en tête de liste, liste bornée. Le nom seul est conservé.
 */
export function rememberRecentUser(
	serverId: string | undefined,
	user: RecentUser,
	storage: StorageLike | null
): readonly RecentUser[] {
	if (!serverId || !isRecentUser(user)) return [];

	const map = recentUsersMap(storage);
	const previous = map[serverId] ?? [];
	const next = [user, ...previous.filter((entry) => entry.Id !== user.Id)].slice(
		0,
		MAX_RECENT_USERS
	);

	const credentials = readCredentials(storage);
	writeCredentials({ ...credentials, [RECENT_USERS_KEY]: { ...map, [serverId]: next } }, storage);

	return next;
}

/** Préférence persistée, vraie par défaut comme `appSettings.enableAutoLogin()`. */
export function readRememberMe(storage: StorageLike | null): boolean {
	try {
		return storage?.getItem(REMEMBER_ME_KEY) !== 'false';
	} catch {
		return true;
	}
}

export function writeRememberMe(value: boolean, storage: StorageLike | null): void {
	try {
		storage?.setItem(REMEMBER_ME_KEY, value ? 'true' : 'false');
	} catch {
		// Stockage inaccessible (mode privé) : la session en cours reste valable.
	}
}

/**
 * Retire le jeton persisté sans fermer la session en cours : « se souvenir de
 * moi » décoché signifie que le prochain démarrage repartira sur le login.
 */
export function clearPersistedToken(
	serverId: string | undefined,
	storage: StorageLike | null
): void {
	if (!serverId) return;

	const credentials = readCredentials(storage);
	const servers = credentials.Servers.map((server: StoredServer) =>
		server.Id === serverId ? { ...server, AccessToken: null, UserId: null } : server
	);

	writeCredentials({ ...credentials, Servers: servers }, storage);
}
