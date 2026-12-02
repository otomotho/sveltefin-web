import { defaultStorage, type StorageLike } from '../connection/credentials.js';

/**
 * `deviceId` stable, au format exact de la référence.
 *
 * `jellyfin-web@6d967b1` (`src/components/apphost.js`) lit la clé
 * `_deviceId2` de `appSettings` (= `localStorage`, valeur brute) et, si elle
 * manque, génère `btoa(navigator.userAgent + '|' + Date.now())` puis remplace
 * les `=` du base64 par `1`. On ne réinvente ni la clé ni la génération : un
 * client qui se présente avec le même `deviceId` retrouve ses sessions.
 */
export const DEVICE_ID_STORAGE_KEY = '_deviceId2';

/** Nom d'appareil par défaut de la référence (`getDeviceName()`). */
export const DEVICE_NAME = 'Web Browser';

export interface DeviceIdOptions {
	/** Par défaut `navigator.userAgent` (chaîne vide hors navigateur). */
	readonly userAgent?: string;
	/** Source de l'horodatage ; injectable pour des tests déterministes. */
	readonly now?: () => number;
}

function browserUserAgent(): string {
	return typeof navigator === 'undefined' ? '' : navigator.userAgent;
}

/**
 * Génération de la référence : base64 de `UA|timestamp`, `=` remplacé par `1`.
 * Sans `btoa` (environnement exotique), la référence retombe sur le timestamp
 * seul — on garde ce repli plutôt que d'échouer au démarrage.
 */
export function generateDeviceId(userAgent: string, now: number): string {
	const joined = `${userAgent}|${now}`;

	if (typeof btoa === 'function') {
		try {
			return btoa(joined).replaceAll('=', '1');
		} catch {
			// Caractères hors Latin-1 : on utilise le repli de la référence.
		}
	}

	return String(now);
}

/**
 * Rend le `deviceId` persistant : lecture brute, génération seulement si la
 * clé est absente, écriture immédiate. Une erreur de stockage (mode privé) ne
 * casse pas le démarrage : l'identifiant reste celui de la session en cours.
 */
export function readDeviceId(
	storage: StorageLike | null = defaultStorage(),
	options: DeviceIdOptions = {}
): string {
	try {
		const existing = storage?.getItem(DEVICE_ID_STORAGE_KEY);
		if (existing) return existing;
	} catch {
		// Stockage inaccessible : on génère sans persister.
	}

	const id = generateDeviceId(options.userAgent ?? browserUserAgent(), (options.now ?? Date.now)());

	try {
		storage?.setItem(DEVICE_ID_STORAGE_KEY, id);
	} catch {
		// Idem : la session marche, l'identifiant sera régénéré au prochain boot.
	}

	return id;
}

/** Suppression explicite ; le prochain `readDeviceId` génère un nouvel identifiant. */
export function resetStoredDeviceId(storage: StorageLike | null = defaultStorage()): void {
	try {
		storage?.removeItem(DEVICE_ID_STORAGE_KEY);
	} catch {
		// Rien à faire : l'appelant recrée de toute façon un identifiant en mémoire.
	}
}
