/**
 * Instant mix / radio (M3, issue #38).
 *
 * La référence (`playbackmanager.js:4158`, `instantMix`) demande
 * `GET /Items/{id}/InstantMix` avec `{ UserId, Limit: 200 }`, puis **remplace
 * la file** par les items reçus (`play({ items })`). Le client de ce repo
 * sérialise les mêmes valeurs en camelCase (`userId`, `limit`), convention de
 * tous ses appels : ce sont les paramètres de la référence, à la casse de
 * l'API du SDK.
 *
 * `replace` repart de la première piste et remet `repeat` à `none`, comme
 * `setPlaylist` de la référence. Un mix vide ne touche pas à la file.
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult,
	InstantMixApiGetInstantMixFromItemRequest
} from '../api/index.js';

/** `Limit: 200` de `playbackmanager.js`. */
export const INSTANT_MIX_LIMIT = 200;

export type InstantMixParams = Omit<InstantMixApiGetInstantMixFromItemRequest, 'itemId'>;

export interface InstantMixClient {
	getInstantMix(itemId: string, params?: InstantMixParams): Promise<BaseItemDtoQueryResult>;
}

export interface InstantMixQueue {
	replace(inputs: readonly BaseItemDto[]): void;
}

/** Paramètres exacts envoyés par la référence. */
export function instantMixParams(userId: string): InstantMixParams {
	return { userId, limit: INSTANT_MIX_LIMIT };
}

export async function fetchInstantMixItems(
	client: InstantMixClient,
	itemId: string,
	userId: string
): Promise<BaseItemDto[]> {
	const result = await client.getInstantMix(itemId, instantMixParams(userId));
	return result.Items ?? [];
}

/** Remplace la file par le mix ; `false` si le mix est vide. */
export function applyInstantMix(queue: InstantMixQueue, items: readonly BaseItemDto[]): boolean {
	if (items.length === 0) return false;
	queue.replace(items);
	return true;
}
