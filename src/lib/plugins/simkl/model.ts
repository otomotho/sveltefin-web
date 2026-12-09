/**
 * Modèle du plugin Simkl : activation, cible et file locale.
 *
 * Rien ici ne fait de réseau : la lecture de la config, le mapping
 * Jellyfin → Simkl et la persistance de la file sont purs et testables.
 */
import type { StorageLike } from '../../connection/index.js';
import type { RatingWrittenEvent } from '../events.js';

export const SIMKL_TOKEN_KEY = 'sveltefin.simkl.token.v1';
export const SIMKL_QUEUE_KEY = 'sveltefin.simkl.queue.v1';

/** Clés **par utilisateur** : deux comptes du même navigateur ne partagent rien. */
export function tokenKey(userId: string): string {
	return `${SIMKL_TOKEN_KEY}.${userId}`;
}

export function queueKey(userId: string): string {
	return `${SIMKL_QUEUE_KEY}.${userId}`;
}

export interface SimklSettings {
	readonly clientId: string;
}

export type SimklKind = 'movies' | 'shows';
export type SimklIdKey = 'tmdb' | 'imdb';

export interface SimklTarget {
	readonly kind: SimklKind;
	readonly idKey: SimklIdKey;
	readonly idValue: string;
}

export interface SimklQueueEntry extends SimklTarget {
	readonly itemId: string;
	/** 1–10, ou `null` pour retirer la note. */
	readonly rating: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `config.sveltefin.simkl.clientId` non vide, sinon `null` (plugin inerte). */
export function readSimklSettings(config: unknown): SimklSettings | null {
	if (!isRecord(config) || !isRecord(config.sveltefin) || !isRecord(config.sveltefin.simkl)) {
		return null;
	}
	const clientId = config.sveltefin.simkl.clientId;
	if (typeof clientId !== 'string' || !clientId.trim()) return null;
	return { clientId: clientId.trim() };
}

/** Films et séries seulement ; `ProviderIds.Tmdb` puis `Imdb`. */
export function targetFromRatingEvent(event: RatingWrittenEvent): SimklTarget | null {
	const kind: SimklKind | null =
		event.type === 'Movie' ? 'movies' : event.type === 'Series' ? 'shows' : null;
	if (!kind) return null;

	if (event.rating !== null && (!Number.isInteger(event.rating) || event.rating < 1 || event.rating > 10)) {
		return null;
	}

	const providerIds = event.providerIds ?? {};
	const tmdb = typeof providerIds.Tmdb === 'string' ? providerIds.Tmdb.trim() : '';
	if (tmdb) return { kind, idKey: 'tmdb', idValue: tmdb };

	const imdb = typeof providerIds.Imdb === 'string' ? providerIds.Imdb.trim() : '';
	if (imdb) return { kind, idKey: 'imdb', idValue: imdb };

	return null;
}

/** Ajoute ou remplace l'entrée du même item (la dernière note gagne). */
export function enqueueRating(
	queue: readonly SimklQueueEntry[],
	entry: SimklQueueEntry
): SimklQueueEntry[] {
	const next = queue.filter((candidate) => candidate.itemId !== entry.itemId);
	next.push(entry);
	return next;
}

function readEntry(value: unknown): SimklQueueEntry | null {
	if (!isRecord(value)) return null;
	if (value.kind !== 'movies' && value.kind !== 'shows') return null;
	if (value.idKey !== 'tmdb' && value.idKey !== 'imdb') return null;
	if (typeof value.idValue !== 'string' || !value.idValue.trim()) return null;
	if (typeof value.itemId !== 'string' || !value.itemId.trim()) return null;

	const rating = value.rating;
	if (rating !== null && (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 10)) {
		return null;
	}

	return {
		kind: value.kind,
		idKey: value.idKey,
		idValue: value.idValue.trim(),
		itemId: value.itemId,
		rating
	};
}

/** Relit la file persistée sans jamais faire confiance au JSON. */
export function parseQueue(raw: string | null): SimklQueueEntry[] {
	if (!raw) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];

	const entries: SimklQueueEntry[] = [];
	for (const value of parsed) {
		const entry = readEntry(value);
		if (entry) entries.push(entry);
	}
	return entries;
}

export function readQueue(storage: StorageLike | null, userId: string): SimklQueueEntry[] {
	if (!storage || !userId) return [];
	try {
		return parseQueue(storage.getItem(queueKey(userId)));
	} catch {
		return [];
	}
}

export function writeQueue(
	storage: StorageLike | null,
	userId: string,
	queue: readonly SimklQueueEntry[]
): void {
	if (!storage || !userId) return;
	try {
		storage.setItem(queueKey(userId), JSON.stringify(queue));
	} catch {
		// Quota plein : l'état mémoire reste la source du prochain essai.
	}
}

export function readToken(storage: StorageLike | null, userId: string): string | null {
	if (!storage || !userId) return null;
	try {
		const token = storage.getItem(tokenKey(userId));
		return token && token.trim() ? token : null;
	} catch {
		return null;
	}
}

/** Le token vit dans `localStorage` ; il n'est jamais loggé ni commité. */
export function writeToken(
	storage: StorageLike | null,
	userId: string,
	token: string | null
): void {
	if (!storage || !userId) return;
	try {
		if (token) storage.setItem(tokenKey(userId), token);
		else storage.removeItem(tokenKey(userId));
	} catch {
		// Stockage indisponible : la session reste en mémoire.
	}
}
