import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';

import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

import { mockGridFilterRoutes } from './media-grid';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

export const BOOK_ID = 'b00c1d2e3f405162738495a6b7c8d9e0';
export const BOOK_TITLE = 'Le Petit Serveur';
export const PDF_BOOK_ID = 'b00c1d2e3f405162738495a6b7c8d9e1';
export const PDF_BOOK_TITLE = 'Le Petit Serveur — PDF';
export const CBZ_BOOK_ID = 'b00c1d2e3f405162738495a6b7c8d9e2';
export const CBZ_BOOK_TITLE = 'Le Petit Serveur — comics';
export const UNSUPPORTED_BOOK_ID = 'b00c1d2e3f405162738495a6b7c8d9e3';
export const UNSUPPORTED_BOOK_TITLE = 'Le Petit Serveur — mobi';

export type BookFixtureFormat = 'epub' | 'pdf' | 'cbz' | 'mobi';

export interface BookFixture {
	readonly id: string;
	readonly title: string;
	readonly format: BookFixtureFormat;
	readonly container: string;
	readonly file: string;
}

export const BOOK_FIXTURES: Record<BookFixtureFormat, BookFixture> = {
	epub: {
		id: BOOK_ID,
		title: BOOK_TITLE,
		format: 'epub',
		container: 'epub',
		file: join(FIXTURES, 'epub', 'sample.epub')
	},
	pdf: {
		id: PDF_BOOK_ID,
		title: PDF_BOOK_TITLE,
		format: 'pdf',
		container: 'pdf',
		file: join(FIXTURES, 'pdf', 'sample.pdf')
	},
	cbz: {
		id: CBZ_BOOK_ID,
		title: CBZ_BOOK_TITLE,
		format: 'cbz',
		container: 'cbz',
		file: join(FIXTURES, 'cbz', 'sample.cbz')
	},
	mobi: {
		id: UNSUPPORTED_BOOK_ID,
		title: UNSUPPORTED_BOOK_TITLE,
		format: 'mobi',
		container: 'mobi',
		file: join(FIXTURES, 'pdf', 'corrupt.pdf')
	}
};

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function cover(title: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
		<rect width="240" height="360" fill="#243b55"/>
		<rect x="24" y="24" width="192" height="312" fill="#f4efe3"/>
		<text x="120" y="160" text-anchor="middle" font-family="Georgia, serif" font-size="22" font-weight="700" fill="#243b55">${escapeXml(title)}</text>
		<text x="120" y="196" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="#243b55">Sveltefin</text>
	</svg>`;
}

function bookItem(fixture: BookFixture): BaseItemDto {
	return {
		Id: fixture.id,
		Name: fixture.title,
		Type: 'Book',
		MediaType: 'Book',
		Container: fixture.container,
		ProductionYear: 2026,
		IsFolder: false,
		ImageTags: { Primary: 'book-cover' },
		UserData: { Key: fixture.id, Played: false, PlaybackPositionTicks: 0 }
	};
}

export interface BooksMockOptions {
	/** Format du livre servi par la bibliothèque. `epub` par défaut. */
	format?: BookFixtureFormat;
	/** `sample` sert la fixture, `trapped` le PDF piégé, `corrupt` un fichier illisible, `missing` un 404. */
	download?: 'sample' | 'trapped' | 'corrupt' | 'missing';
}

/**
 * Bibliothèque de livres : la grille, la fiche et le fichier de fixture du
 * format demandé. Les routes sont enregistrées après celles de l'accueil, donc
 * elles gagnent pour ce test.
 */
export async function mockBooksRoutes(
	page: Page,
	options: BooksMockOptions = {}
): Promise<void> {
	const fixture = BOOK_FIXTURES[options.format ?? 'epub'];
	const download = options.download ?? 'sample';

	await page.route((url) => url.pathname === '/Items', (route) => {
		const includeTypes = new URL(route.request().url()).searchParams.getAll('includeItemTypes');
		const items = includeTypes.includes('Book') ? [bookItem(fixture)] : [];
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
		});
	});

	await page.route(
		(url) => url.pathname === `/Items/${fixture.id}`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(bookItem(fixture))
			})
	);

	await page.route(
		(url) => url.pathname === `/Items/${fixture.id}/Images/Primary`,
		(route) =>
			route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: cover(fixture.title)
			})
	);

	await page.route((url) => url.pathname === `/Items/${fixture.id}/Download`, (route) => {
		if (download === 'missing') {
			return route.fulfill({ status: 404, body: 'not found' });
		}

		const body =
			download === 'corrupt'
				? Buffer.from(`ceci n'est pas un ${fixture.format}`)
				: download === 'trapped'
					? readFileSync(join(FIXTURES, 'pdf', 'trapped.pdf'))
					: readFileSync(fixture.file);

		return route.fulfill({
			status: 200,
			contentType: contentTypeFor(fixture.format),
			body
		});
	});

	// Après les routes catch-all ci-dessus : `/Items/Filters` ne doit pas être
	// pris pour `/Items/{id}`.
	await mockGridFilterRoutes(page);
}

function contentTypeFor(format: BookFixtureFormat): string {
	switch (format) {
		case 'pdf':
			return 'application/pdf';
		case 'cbz':
			return 'application/vnd.comicbook+zip';
		case 'epub':
			return 'application/epub+zip';
		default:
			return 'application/octet-stream';
	}
}

/** Amène l'écran à la fiche du livre puis ouvre le lecteur. */
export async function openBookReader(
	page: Page,
	format: BookFixtureFormat = 'epub'
): Promise<void> {
	const fixture = BOOK_FIXTURES[format];

	await page.goto('/web/#/books');
	await page.getByTestId('media-grid-item').first().getByRole('link').click();
	await page.waitForURL(new RegExp(`#/details\\?id=${fixture.id}$`));
	await page.getByRole('button', { name: 'Lire' }).click();
	await page.getByTestId('book-reader').waitFor();
}
