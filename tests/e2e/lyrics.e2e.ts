import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

import { createHtmlValidator, messagesOf } from '../helpers/html';
import {
	LYRICS_TRACK_ID,
	TICKS_PER_SECOND,
	mockLyricsRoutes,
	seedPlaybackQueue,
	type LyricsBody
} from './lyrics';
import { signInWithFixture } from './session';

const SCREENSHOTS = 'qa/visual/lyrics';

const SYNCED: LyricsBody = {
	Metadata: { IsSynced: true },
	Lyrics: [
		{ Text: 'Quand la nuit tombe sur la ville', Start: 0 },
		{ Text: 'Les néons dessinent nos pas', Start: 2 * TICKS_PER_SECOND },
		{ Text: 'On avance sans bruit', Start: 4 * TICKS_PER_SECOND },
		{ Text: 'Et le monde attend', Start: 6 * TICKS_PER_SECOND },
		{ Text: 'Un dernier refrain', Start: 8 * TICKS_PER_SECOND }
	]
};

const UNSYNCED: LyricsBody = {
	Metadata: { IsSynced: false },
	Lyrics: [
		{ Text: 'Un premier couplet sans horodatage' },
		{ Text: 'Un second couplet posé là' },
		{ Text: 'Et un refrain que l’on reprend' }
	]
};

function longSynced(count: number): LyricsBody {
	return {
		Metadata: { IsSynced: true },
		Lyrics: Array.from({ length: count }, (_, index) => ({
			Text: `Ligne ${index + 1} de la chanson`,
			Start: index * 2 * TICKS_PER_SECOND
		}))
	};
}

function watchConsole(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];

	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	return { consoleErrors, pageErrors };
}

async function expectValidHtml(page: Page): Promise<void> {
	const report = await createHtmlValidator({ frameworkShell: true }).validateString(
		await page.content()
	);
	expect(messagesOf(report)).toEqual([]);
	expect(report.valid).toBe(true);
}

async function openLyrics(page: Page, itemId: string = LYRICS_TRACK_ID): Promise<void> {
	await page.goto(`/web/#/lyrics?id=${itemId}`);
	await expect(page.getByTestId('lyrics-page')).toBeVisible();
}

// Les requêtes `/Audio/{id}/Lyrics` passent par `page.route` : le service worker
// de production les intercepterait sinon (même choix que les autres écrans).
test.use({ serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
	await signInWithFixture(page);
});

test('paroles synchronisées : la ligne de la position courante est la seule active', async ({
	page
}) => {
	const { consoleErrors, pageErrors } = watchConsole(page);
	const mediaRequests: string[] = [];
	page.on('request', (request) => {
		if (/\/Audio\/[^/]+\/universal$/.test(new URL(request.url()).pathname)) {
			mediaRequests.push(request.url());
		}
	});

	await seedPlaybackQueue(page, 2 * TICKS_PER_SECOND + 500_000);
	await mockLyricsRoutes(page, SYNCED);
	await openLyrics(page);

	const active = page.locator('[data-testid="lyrics-page"] [aria-current="true"]');
	await expect(active).toHaveCount(1);
	await expect(active).toHaveText('Les néons dessinent nos pas');
	await expect(
		page.getByRole('button', { name: 'Quand la nuit tombe sur la ville' })
	).not.toHaveAttribute('aria-current', 'true');

	// Les trois niveaux de la référence : passé 0,7, courant 1, futur 0,3.
	await expect
		.poll(() =>
			page
				.locator('.lyrics-line')
				.evaluateAll((lines) => lines.map((line) => getComputedStyle(line).opacity))
		)
		.toEqual(['0.7', '1', '0.3', '0.3', '0.3']);

	// La page ne crée aucun média : un seul `<audio>` (le moteur global) et
	// aucune requête de flux.
	await expect(page.locator('audio')).toHaveCount(1);
	expect(mediaRequests).toEqual([]);
	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	await expectValidHtml(page);
});

test('cliquer la quatrième ligne déplace la position et la surligne', async ({ page }) => {
	await seedPlaybackQueue(page, 0);
	await mockLyricsRoutes(page, SYNCED);
	await openLyrics(page);

	const fourth = page.getByRole('button', { name: 'Et le monde attend' });
	await expect(fourth).toHaveAttribute('data-lyrictime', String(6 * TICKS_PER_SECOND));
	await fourth.click();

	await expect(page.locator('[data-line-index="3"]')).toHaveAttribute('aria-current', 'true');
	const positions = await page.evaluate(() => {
		const parsed: Array<{ positionTicks?: number }> = [];
		for (const key of Object.keys(localStorage)) {
			if (!key.startsWith('sveltefin.playback.queue.v1')) continue;
			const raw = localStorage.getItem(key);
			if (raw) parsed.push(JSON.parse(raw) as { positionTicks?: number });
		}
		return parsed.map((entry) => entry.positionTicks);
	});
	expect(positions).toContain(6 * TICKS_PER_SECOND);
});

test('paroles non synchronisées : texte lisible et défilable, sans surlignage', async ({
	page
}) => {
	const { consoleErrors, pageErrors } = watchConsole(page);
	await seedPlaybackQueue(page, 0);
	await mockLyricsRoutes(page, {
		Lyrics: Array.from({ length: 30 }, (_, index) => ({
			Text: `Couplet ${index + 1} : le texte défile sans horodatage`
		}))
	});
	await openLyrics(page);
	await page.setViewportSize({ width: 390, height: 844 });

	const region = page.getByTestId('lyrics-scroll');
	await expect(region).toBeVisible();
	await expect(region.getByText('Couplet 1 : le texte défile sans horodatage')).toBeVisible();
	await expect(page.locator('[data-testid="lyrics-page"] [aria-current="true"]')).toHaveCount(0);
	await expect(
		page.getByTestId('lyrics-page').getByRole('button')
	).toHaveCount(0);

	const scrolls = await region.evaluate(
		(element) => element.scrollHeight > element.clientHeight + 1
	);
	expect(scrolls).toBe(true);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	await expectValidHtml(page);
});

test('absence de paroles : état explicite, jamais un écran vide', async ({ page }) => {
	const { consoleErrors, pageErrors } = watchConsole(page);
	await seedPlaybackQueue(page, 0);
	// Réponse 200 sans ligne : le cas 404 est couvert par le test unitaire et la
	// capture « sans paroles », où l'erreur réseau attendue n'est pas jugée.
	await mockLyricsRoutes(page, { Lyrics: [] });
	await openLyrics(page);

	await expect(
		page.getByRole('heading', { level: 2, name: 'Aucune parole trouvée' })
	).toBeVisible();
	await expect(page.getByTestId('lyrics-scroll')).toHaveCount(0);

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
	await expectValidHtml(page);
});

test('sans lecture ni identifiant : état explicite avec retour à la musique', async ({ page }) => {
	await page.goto('/web/#/lyrics');

	await expect(
		page.getByRole('heading', { level: 2, name: 'Aucune lecture en cours' })
	).toBeVisible();
	await expect(
		page.getByTestId('lyrics-page').getByRole('link', { name: 'Musique', exact: true })
	).toHaveAttribute('href', '#/music');
});

test('l’autodéfilement recentre la ligne active et respecte la mise en page', async ({ page }) => {
	await seedPlaybackQueue(page, 30 * 2 * TICKS_PER_SECOND);
	await mockLyricsRoutes(page, longSynced(40));
	await openLyrics(page);

	const active = page.locator('[data-testid="lyrics-page"] [aria-current="true"]');
	await expect(active).toHaveCount(1);
	await expect(active).toContainText('Ligne 31');

	const region = page.getByTestId('lyrics-scroll');
	await expect
		.poll(() => region.evaluate((element) => element.scrollTop))
		.toBeGreaterThan(0);
});

test('pas de débordement horizontal à 390, 1440 et 1920', async ({ page }) => {
	await seedPlaybackQueue(page, 2 * TICKS_PER_SECOND);
	await mockLyricsRoutes(page, SYNCED);

	for (const width of [390, 1440, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await openLyrics(page);
		await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
		await page.waitForLoadState('networkidle');

		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow, `${width}px`).toBe(0);
	}
});

test.describe('porte visuelle', () => {
	mkdirSync(SCREENSHOTS, { recursive: true });

	const viewports = [
		{ name: '390x844', width: 390, height: 844 },
		{ name: '1440x900', width: 1440, height: 900 }
	];

	for (const viewport of viewports) {
		test(`synchronisée ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await seedPlaybackQueue(page, 2 * TICKS_PER_SECOND + 500_000);
			await mockLyricsRoutes(page, SYNCED);
			await openLyrics(page);
			await expect(page.locator('[aria-current="true"]')).toHaveText(
				'Les néons dessinent nos pas'
			);
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({
				path: `${SCREENSHOTS}/synchronisee-${viewport.name}.png`
			});
		});

		test(`non synchronisée ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await seedPlaybackQueue(page, 0);
			await mockLyricsRoutes(page, UNSYNCED);
			await openLyrics(page);
			await expect(page.getByText('Un second couplet posé là')).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({
				path: `${SCREENSHOTS}/non-synchronisee-${viewport.name}.png`
			});
		});

		test(`sans paroles ${viewport.name}`, async ({ page }) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await seedPlaybackQueue(page, 0);
			await mockLyricsRoutes(page, null);
			await openLyrics(page);
			await expect(
				page.getByRole('heading', { level: 2, name: 'Aucune parole trouvée' })
			).toBeVisible();
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(200);

			await page.screenshot({ path: `${SCREENSHOTS}/sans-paroles-${viewport.name}.png` });
		});
	}
});
