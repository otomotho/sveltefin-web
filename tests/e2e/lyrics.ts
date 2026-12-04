import type { Page } from '@playwright/test';

import { DEMO_USER_ID } from '../fixtures/api';

export const LYRICS_TRACK_ID = 'lyrics-track';
export const LYRICS_STORAGE_KEY = 'sveltefin.playback.queue.v1';
export const TICKS_PER_SECOND = 10_000_000;

export interface LyricLineFixture {
	readonly Text: string;
	readonly Start?: number;
}

export interface LyricsBody {
	readonly Metadata?: { readonly IsSynced?: boolean };
	readonly Lyrics: LyricLineFixture[];
}

/**
 * Sème la file audio avant le premier rendu. `AudioEngine` construit sa clé au
 * montage : sans suffixe si la session n'est pas encore restaurée, avec
 * l'identifiant utilisateur sinon. On écrit les deux pour ne dépendre ni de
 * l'ordre de restauration ni du singleton.
 */
export async function seedPlaybackQueue(
	page: Page,
	positionTicks: number,
	itemId: string = LYRICS_TRACK_ID
): Promise<void> {
	await page.addInitScript(
		({ key, userId, itemId, positionTicks }) => {
			const payload = JSON.stringify({
				version: 1,
				items: [itemId],
				index: 0,
				repeat: 'none',
				shuffle: false,
				positionTicks
			});
			localStorage.setItem(`${key}.${userId}`, payload);
			localStorage.setItem(key, payload);
		},
		{ key: LYRICS_STORAGE_KEY, userId: DEMO_USER_ID, itemId, positionTicks }
	);
}

/** Répond à `GET /Audio/{id}/Lyrics` pour la piste des fixtures. */
export async function mockLyricsRoutes(
	page: Page,
	body: LyricsBody | null,
	options: { readonly status?: number; readonly itemId?: string } = {}
): Promise<void> {
	const itemId = options.itemId ?? LYRICS_TRACK_ID;
	await page.route(
		(url) => url.pathname === `/Audio/${itemId}/Lyrics`,
		(route) =>
			body === null
				? route.fulfill({ status: options.status ?? 404, body: '' })
				: route.fulfill({
						status: options.status ?? 200,
						contentType: 'application/json',
						body: JSON.stringify(body)
					})
	);
}
