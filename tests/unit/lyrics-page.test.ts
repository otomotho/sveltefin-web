import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient } from '#lib/api/index.js';
import { getAudioEngine } from '#lib/playback/audio-engine.svelte.js';
import LyricsPage from '../../src/lib/lyrics/LyricsPage.svelte';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const ITEM_ID = 'lyrics-page-track';
const TICKS_PER_SECOND = 10_000_000;

const SYNCED_LYRICS = {
	Metadata: { IsSynced: true },
	Lyrics: [
		{ Text: 'Première ligne', Start: 0 },
		{ Text: 'Deuxième ligne', Start: 2 * TICKS_PER_SECOND },
		{ Text: 'Troisième ligne', Start: 4 * TICKS_PER_SECOND }
	]
};

const UNSYNCED_LYRICS = {
	Metadata: { IsSynced: false },
	Lyrics: [
		{ Text: 'Un couplet sans horodatage' },
		{ Text: 'Un second couplet sans horodatage' }
	]
};

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'lyrics-page-token',
		deviceInfo: { id: 'lyrics-page-device', name: 'Bun test' },
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function serve(handler: () => Response): void {
	server.use(http.get(`${JELLYFIN_ORIGIN}/Audio/${ITEM_ID}/Lyrics`, handler));
}

/** Installe la piste courante et sa position dans le moteur audio global. */
function play(itemId: string, positionTicks: number): void {
	const queue = getAudioEngine().queue;
	queue.clear();
	queue.replace([itemId]);
	queue.setPositionTicks(positionTicks);
}

async function renderPage(itemId: string | null = ITEM_ID) {
	return renderWithProviders(LyricsPage, {
		props: { client: createClient(), itemId }
	});
}

beforeEach(() => {
	const engine = getAudioEngine();
	// Le moteur n'attache son lecteur qu'au montage d'`AudioEngine` ; en test on
	// monte un élément minimal pour que `seek` écrive la position de la file.
	engine.attach(document.createElement('audio'));
	engine.queue.clear();
	engine.queue.setPositionTicks(0);
});

afterEach(() => {
	document.body.innerHTML = '';
});

describe('page paroles — paroles synchronisées', () => {
	it('surligne la ligne correspondant à la position de lecture', async () => {
		serve(() => HttpResponse.json(SYNCED_LYRICS));
		play(ITEM_ID, 2 * TICKS_PER_SECOND + 1);

		const { findByRole, container } = await renderPage();

		const active = await findByRole('button', { name: 'Deuxième ligne' });
		expect(active.getAttribute('aria-current')).toBe('true');
		expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
		expect(
			container.querySelector('[data-line-index="0"]')?.getAttribute('aria-current')
		).toBeNull();
	});

	it('suit les changements de position sans recréer de média', async () => {
		serve(() => HttpResponse.json(SYNCED_LYRICS));
		play(ITEM_ID, 0);

		const { findByRole, container } = await renderPage();
		const first = await findByRole('button', { name: 'Première ligne' });
		expect(first.getAttribute('aria-current')).toBe('true');

		getAudioEngine().queue.setPositionTicks(4 * TICKS_PER_SECOND);

		await waitFor(() => {
			expect(
				container.querySelector('[data-line-index="2"]')?.getAttribute('aria-current')
			).toBe('true');
		});
		expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
	});

	it('cliquer une ligne déplace la position de la file', async () => {
		serve(() => HttpResponse.json(SYNCED_LYRICS));
		play(ITEM_ID, 0);

		const { findByRole } = await renderPage();
		const third = await findByRole('button', { name: 'Troisième ligne' });

		await fireEvent.click(third);

		expect(getAudioEngine().queue.positionTicks).toBe(4 * TICKS_PER_SECOND);
		expect(third.getAttribute('aria-current')).toBe('true');
	});
});

describe('page paroles — paroles non synchronisées', () => {
	it('affiche le texte sans surlignage ni contrôle de position', async () => {
		serve(() => HttpResponse.json(UNSYNCED_LYRICS));
		play(ITEM_ID, 0);

		const { findByText, container } = await renderPage();

		expect(
			await findByText('Un couplet sans horodatage')
		).toBeVisible();
		expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
		expect(container.querySelectorAll('button')).toHaveLength(0);
	});
});

describe('page paroles — états explicites', () => {
	it('affiche « Aucune parole trouvée » quand le serveur répond 404', async () => {
		serve(() => new HttpResponse(null, { status: 404 }));
		play(ITEM_ID, 0);

		const { findByRole } = await renderPage();

		expect(
			await findByRole('heading', { level: 2, name: 'Aucune parole trouvée' })
		).toBeVisible();
	});

	it('affiche « Aucune parole trouvée » quand la réponse ne contient aucune ligne', async () => {
		serve(() => HttpResponse.json({ Lyrics: [] }));
		play(ITEM_ID, 0);

		const { findByRole } = await renderPage();

		expect(
			await findByRole('heading', { level: 2, name: 'Aucune parole trouvée' })
		).toBeVisible();
	});

	it('affiche une erreur réessayable sur une panne serveur', async () => {
		let calls = 0;
		serve(() => {
			calls += 1;
			return calls === 1
				? new HttpResponse(null, { status: 500 })
				: HttpResponse.json(SYNCED_LYRICS);
		});
		play(ITEM_ID, 0);

		const { findByRole } = await renderPage();

		expect(await findByRole('alert')).toBeVisible();
		await fireEvent.click(await findByRole('button', { name: 'Réessayer' }));

		expect(
			await findByRole('button', { name: 'Première ligne' })
		).toBeVisible();
		expect(calls).toBe(2);
	});

	it('affiche un état explicite sans lecture en cours ni identifiant', async () => {
		const queue = getAudioEngine().queue;
		queue.clear();

		const { findByRole } = await renderPage(null);

		expect(
			await findByRole('heading', { level: 2, name: 'Aucune lecture en cours' })
		).toBeVisible();
	});
});

describe('page paroles — autodéfilement', () => {
	const LONG_LYRICS = {
		Metadata: { IsSynced: true },
		Lyrics: Array.from({ length: 30 }, (_, index) => ({
			Text: `Ligne ${index + 1}`,
			Start: index * 2 * TICKS_PER_SECOND
		}))
	};

	interface ScrollCall {
		readonly behavior?: ScrollBehavior;
		readonly top?: number;
	}

	async function withScrollSpy(
		run: (calls: ScrollCall[]) => Promise<void>
	): Promise<void> {
		const calls: ScrollCall[] = [];
		const original = Element.prototype.scrollTo;
		Element.prototype.scrollTo = function scrollTo(
			options?: ScrollToOptions | number
		): void {
			calls.push(typeof options === 'object' ? options : { top: options });
		} as typeof Element.prototype.scrollTo;

		try {
			await run(calls);
		} finally {
			Element.prototype.scrollTo = original;
		}
	}

	function fakeReducedMotion(matches: boolean): () => void {
		const original = window.matchMedia;
		window.matchMedia = ((query: string) => ({
			matches: matches && query.includes('reduced-motion'),
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false
		})) as unknown as typeof window.matchMedia;
		return () => {
			window.matchMedia = original;
		};
	}

	it('utilise un défilement instantané sous prefers-reduced-motion', async () => {
		serve(() => HttpResponse.json(LONG_LYRICS));
		play(ITEM_ID, 0);
		const restore = fakeReducedMotion(true);

		try {
			await withScrollSpy(async (calls) => {
				const { findByRole } = await renderPage();
				await findByRole('button', { name: 'Ligne 1' });

				getAudioEngine().queue.setPositionTicks(10 * 2 * TICKS_PER_SECOND);
				await waitFor(() => {
					expect(document.querySelector('[data-line-index="10"]')).toHaveAttribute(
						'aria-current',
						'true'
					);
				});

				expect(calls.at(-1)?.behavior).toBe('auto');
			});
		} finally {
			restore();
		}
	});

	it('utilise un défilement fluide sans préférence de mouvement réduit', async () => {
		serve(() => HttpResponse.json(LONG_LYRICS));
		play(ITEM_ID, 0);
		const restore = fakeReducedMotion(false);

		try {
			await withScrollSpy(async (calls) => {
				const { findByRole } = await renderPage();
				await findByRole('button', { name: 'Ligne 1' });

				getAudioEngine().queue.setPositionTicks(10 * 2 * TICKS_PER_SECOND);
				await waitFor(() => {
					expect(document.querySelector('[data-line-index="10"]')).toHaveAttribute(
						'aria-current',
						'true'
					);
				});

				expect(calls.at(-1)?.behavior).toBe('smooth');
			});
		} finally {
			restore();
		}
	});

	it('suspend l’autodéfilement après une interaction de défilement', async () => {
		serve(() => HttpResponse.json(LONG_LYRICS));
		play(ITEM_ID, 0);
		const restore = fakeReducedMotion(true);

		try {
			await withScrollSpy(async (calls) => {
				const { findByRole } = await renderPage();
				await findByRole('button', { name: 'Ligne 1' });

				window.dispatchEvent(new WheelEvent('wheel'));
				const before = calls.length;

				getAudioEngine().queue.setPositionTicks(20 * 2 * TICKS_PER_SECOND);
				await waitFor(() => {
					expect(document.querySelector('[data-line-index="20"]')).toHaveAttribute(
						'aria-current',
						'true'
					);
				});
				await new Promise((resolve) => setTimeout(resolve, 20));

				expect(calls).toHaveLength(before);
			});
		} finally {
			restore();
		}
	});
});
