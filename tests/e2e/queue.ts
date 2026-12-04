import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEMO_USER_ID } from '../fixtures/api';

const AUDIO_FILE = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'media',
	'audio-tone.wav'
);

export const QUEUE_ITEMS: readonly BaseItemDto[] = [
	{
		Id: 'queue-song-one',
		Name: 'One More Time',
		Type: 'Audio',
		MediaType: 'Audio',
		Album: 'Discovery',
		ArtistItems: [{ Name: 'Daft Punk', Id: 'queue-artist' }],
		RunTimeTicks: 320_400_000,
		ImageTags: { Primary: 'queue-song-one-tag' }
	},
	{
		Id: 'queue-episode',
		Name: 'The Beginning',
		Type: 'Episode',
		MediaType: 'Video',
		SeriesName: 'Severance',
		IndexNumber: 2,
		ParentIndexNumber: 1,
		RunTimeTicks: 3_240_000_000,
		ImageTags: { Primary: 'queue-episode-tag' }
	},
	{
		Id: 'queue-song-two',
		Name: 'Aerodynamic',
		Type: 'Audio',
		MediaType: 'Audio',
		Artists: ['Daft Punk'],
		RunTimeTicks: 210_600_000,
		ImageTags: { Primary: 'queue-song-two-tag' }
	}
];

const STORAGE_KEY = 'sveltefin.playback.queue.v1';

/** Affiche SVG déterministe : la capture montre une vignette, sans PNG committé. */
function svgArtwork(itemId: string): string {
	const label = (itemId.split('-').at(-1) ?? itemId).toUpperCase();
	const hue = (itemId.length * 37) % 360;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112">
		<rect width="112" height="112" fill="hsl(${hue} 52% 34%)"/>
		<text x="56" y="64" text-anchor="middle" font-family="ui-monospace, monospace" font-size="14" font-weight="700" fill="#fff">${label}</text>
	</svg>`;
}

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

/**
 * File restaurée depuis le stockage, comme après un rechargement : seuls les
 * identifiants sont persistés (`playback-queue.svelte.ts`). La page doit donc
 * demander les métadonnées manquantes.
 *
 * Le moteur audio naît quand la session est restaurée : la clé est suffixée de
 * l'identifiant utilisateur. La clé nue est aussi amorcée pour ne pas dépendre
 * du moment exact où le layout monte.
 */
export async function seedQueue(
	page: Page,
	items: readonly BaseItemDto[] = QUEUE_ITEMS,
	index = 0
): Promise<void> {
	await page.addInitScript(
		({ keys, itemIds, startIndex }) => {
			const payload = JSON.stringify({
				version: 1,
				items: itemIds,
				index: startIndex,
				repeat: 'none',
				shuffle: false,
				positionTicks: 0
			});
			for (const key of keys) localStorage.setItem(key, payload);
		},
		{
			keys: [STORAGE_KEY, `${STORAGE_KEY}.${DEMO_USER_ID}`],
			itemIds: items.map((item) => item.Id),
			startIndex: index
		}
	);
}

/** File vide : les clés persistées sont retirées après `seedQueue`. */
export async function clearQueue(page: Page): Promise<void> {
	await page.addInitScript((key) => {
		localStorage.removeItem(key);
		for (const stored of Object.keys(localStorage)) {
			if (stored.startsWith(`${key}.`)) localStorage.removeItem(stored);
		}
	}, STORAGE_KEY);
}

/** `/Items?ids=…` (métadonnées de la file) et les vignettes carrées. */
export async function mockQueueRoutes(
	page: Page,
	items: readonly BaseItemDto[] = QUEUE_ITEMS
): Promise<void> {
	const byId = new Map(items.map((item) => [item.Id, item]));

	const idsOf = (url: URL): string[] => {
		const repeated = [
			...url.searchParams.getAll('ids'),
			...url.searchParams.getAll('ids[]')
		];
		const flattened = repeated.flatMap((value) => value.split(','));
		return [...new Set(flattened.filter(Boolean))];
	};

	await page.route(
		(url) => url.pathname === '/Items',
		(route) => {
			const ids = idsOf(new URL(route.request().url()));
			if (ids.length === 0) return route.fallback();

			const found = ids
				.map((id) => byId.get(id))
				.filter((item): item is BaseItemDto => item !== undefined);

			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: found, TotalRecordCount: found.length, StartIndex: 0 })
			});
		}
	);

	await page.route(
		(url) => /^\/Items\/[^/]+\/Images\/Primary$/.test(url.pathname),
		(route) => {
			const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[2] ?? '');
			return route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: svgArtwork(escapeXml(id))
			});
		}
	);

	// Le saut à un élément démarre la lecture : un vrai WAV évite de déclencher
	// le chemin « piste indisponible » du lecteur.
	await page.route(
		(url) => /^\/Audio\/[^/]+\/universal$/.test(url.pathname),
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'audio/wav',
				body: readFileSync(AUDIO_FILE)
			})
	);
}
