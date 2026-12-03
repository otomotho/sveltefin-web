import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

export const BOOK_ID = 'b00c1d2e3f405162738495a6b7c8d9e0';
export const BOOK_TITLE = 'Le Petit Serveur';

const EPUB_FIXTURE = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'fixtures',
	'epub',
	'sample.epub'
);

export const bookItem: BaseItemDto = {
	Id: BOOK_ID,
	Name: BOOK_TITLE,
	Type: 'Book',
	MediaType: 'Book',
	ProductionYear: 2026,
	IsFolder: false,
	ImageTags: { Primary: 'book-cover' },
	UserData: { Key: BOOK_ID, Played: false, PlaybackPositionTicks: 0 }
};

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function cover(): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
		<rect width="240" height="360" fill="#243b55"/>
		<rect x="24" y="24" width="192" height="312" fill="#f4efe3"/>
		<text x="120" y="160" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="700" fill="#243b55">${escapeXml(BOOK_TITLE)}</text>
		<text x="120" y="196" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="#243b55">Sveltefin</text>
	</svg>`;
}

export interface BooksMockOptions {
	/** Réponse de `/Items/{id}/Download` : `epub` par défaut, sinon erreur. */
	download?: 'epub' | 'missing' | 'corrupt';
}

/**
 * Bibliothèque de livres : une grille d'un livre, sa fiche et le fichier EPUB
 * de fixture. Les routes sont enregistrées après celles de l'accueil, donc
 * elles gagnent pour ce test.
 */
export async function mockBooksRoutes(
	page: Page,
	options: BooksMockOptions = {}
): Promise<void> {
	const download = options.download ?? 'epub';

	await page.route((url) => url.pathname === '/Items', (route) => {
		const includeTypes = new URL(route.request().url()).searchParams.getAll('includeItemTypes');
		const items = includeTypes.includes('Book') ? [bookItem] : [];
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
		});
	});

	await page.route(
		(url) => url.pathname === `/Items/${BOOK_ID}`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(bookItem)
			})
	);

	await page.route(
		(url) => url.pathname === `/Items/${BOOK_ID}/Images/Primary`,
		(route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: cover() })
	);

	await page.route((url) => url.pathname === `/Items/${BOOK_ID}/Download`, (route) => {
		if (download === 'missing') {
			return route.fulfill({ status: 404, body: 'not found' });
		}

		return route.fulfill({
			status: 200,
			contentType: 'application/epub+zip',
			body: download === 'corrupt' ? Buffer.from('ceci nest pas un epub') : readFileSync(EPUB_FIXTURE)
		});
	});

	// Après les routes catch-all ci-dessus : `/Items/Filters` ne doit pas être
	// pris pour `/Items/{id}`.
	await mockGridFilterRoutes(page);
}

/** Amène l'écran à la fiche du livre puis ouvre le lecteur. */
export async function openBookReader(page: Page): Promise<void> {
	await page.goto('/web/#/books');
	await page.getByTestId('media-grid-item').first().getByRole('link').click();
	await page.waitForURL(new RegExp(`#/details\\?id=${BOOK_ID}$`));
	await page.getByRole('button', { name: 'Lire' }).click();
	await page.getByTestId('book-reader').waitFor();
}
