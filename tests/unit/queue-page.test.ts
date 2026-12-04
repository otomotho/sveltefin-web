import { describe, expect, it } from 'bun:test';
import { fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';

import type { BaseItemDto } from '../../src/lib/api/index.js';
import { PlaybackQueue } from '../../src/lib/playback/playback-queue.svelte.js';
import QueuePage from '../../src/lib/queue/QueuePage.svelte';
import type { QueuePageEngine } from '../../src/lib/queue/model.js';
import { renderWithProviders } from '../helpers/render';

const ITEMS: BaseItemDto[] = [
	{
		Id: 'song-1',
		Name: 'One More Time',
		Type: 'Audio',
		MediaType: 'Audio',
		Album: 'Discovery',
		ArtistItems: [{ Name: 'Daft Punk', Id: 'artist-1' }],
		RunTimeTicks: 320_000_0000
	},
	{
		Id: 'episode-1',
		Name: 'The Beginning',
		Type: 'Episode',
		MediaType: 'Video',
		SeriesName: 'Severance',
		IndexNumber: 2,
		ParentIndexNumber: 1,
		RunTimeTicks: 3_000_000_000
	},
	{
		Id: 'song-2',
		Name: 'Aerodynamic',
		Type: 'Audio',
		MediaType: 'Audio',
		Artists: ['Daft Punk'],
		RunTimeTicks: 210_000_0000
	}
];

interface FakeEngine {
	readonly engine: QueuePageEngine;
	readonly queue: PlaybackQueue;
	readonly calls: { play: number; pause: number; stop: number };
	setPlaying(value: boolean): void;
}

function fakeEngine(items: readonly BaseItemDto[], startIndex = 0): FakeEngine {
	const queue = new PlaybackQueue({ storage: null });
	queue.replace(items, { startIndex });
	const calls = { play: 0, pause: 0, stop: 0 };
	const state = { playing: false };

	return {
		queue,
		calls,
		setPlaying(value) {
			state.playing = value;
		},
		engine: {
			queue,
			get status() {
				return state.playing ? 'playing' : 'idle';
			},
			play() {
				calls.play += 1;
			},
			pause() {
				calls.pause += 1;
			},
			stop() {
				calls.stop += 1;
			}
		}
	};
}

function renderPage(fake: FakeEngine) {
	return renderWithProviders(QueuePage, {
		props: { engine: fake.engine, client: null }
	});
}

function row(view: Awaited<ReturnType<typeof renderPage>>, index: number): HTMLElement {
	return view.getAllByTestId('queue-item')[index] as HTMLElement;
}

describe('page file de lecture', () => {
	it('affiche audio et vidéo avec le regroupement de la référence', async () => {
		const fake = fakeEngine(ITEMS);
		const view = await renderPage(fake);

		expect(view.getByRole('heading', { level: 1, name: 'File de lecture' })).toBeInTheDocument();
		expect(view.getByTestId('queue-count')).toHaveTextContent('3 éléments');

		const rows = view.getAllByTestId('queue-item');
		expect(rows).toHaveLength(3);
		expect(rows[0]).toHaveTextContent('One More Time');
		expect(rows[0]).toHaveTextContent('Daft Punk');
		expect(rows[1]).toHaveTextContent('Severance');
		expect(rows[1]).toHaveTextContent('1.2 - The Beginning');
		expect(rows[2]).toHaveTextContent('Aerodynamic');
	});

	it("identifie l'élément en cours et laisse le marqueur suivre la lecture", async () => {
		const fake = fakeEngine(ITEMS);
		const view = await renderPage(fake);

		expect(row(view, 0)).toHaveAttribute('aria-current', 'true');
		expect(row(view, 0)).toHaveAttribute('data-current', 'true');
		expect(view.getAllByTestId('queue-current')).toHaveLength(1);

		fake.queue.next();
		await tick();

		expect(row(view, 0)).not.toHaveAttribute('aria-current');
		expect(row(view, 1)).toHaveAttribute('aria-current', 'true');
	});

	it('saute à un élément en sélectionnant son index et en démarrant la lecture', async () => {
		const fake = fakeEngine(ITEMS);
		const view = await renderPage(fake);

		await fireEvent.click(view.getAllByTestId('queue-item-main')[2]!);
		await tick();

		expect(fake.queue.index).toBe(2);
		expect(fake.calls.play).toBe(1);
		expect(row(view, 2)).toHaveAttribute('aria-current', 'true');
	});

	it('réordonne avec les boutons et garde le même élément courant', async () => {
		const fake = fakeEngine(ITEMS);
		const view = await renderPage(fake);

		await fireEvent.click(view.getAllByTestId('queue-move-down')[0]!);
		await tick();

		expect(fake.queue.items.map((entry) => entry.itemId)).toEqual([
			'episode-1',
			'song-1',
			'song-2'
		]);
		expect(fake.queue.index).toBe(1);
		expect(row(view, 0)).toHaveTextContent('Severance');
		expect(row(view, 1)).toHaveAttribute('aria-current', 'true');
	});

	it('retire un élément ; le retrait de l’élément courant poursuit la lecture', async () => {
		const fake = fakeEngine(ITEMS, 1);
		fake.setPlaying(true);
		const view = await renderPage(fake);

		await fireEvent.click(view.getAllByTestId('queue-remove')[1]!);
		await tick();

		expect(fake.queue.items.map((entry) => entry.itemId)).toEqual(['song-1', 'song-2']);
		expect(fake.calls.play).toBe(1);
		expect(row(view, 1)).toHaveAttribute('aria-current', 'true');
	});

	it('accorde le compteur au singulier', async () => {
		const one = await renderPage(fakeEngine([ITEMS[0]!]));
		expect(one.getByTestId('queue-count')).toHaveTextContent('1 élément');
	});

	it('affiche un état vide explicite quand la file est vide', async () => {
		const fake = fakeEngine([]);
		const view = await renderPage(fake);

		expect(view.getByTestId('queue-empty')).toBeInTheDocument();
		expect(
			view.getByRole('heading', { level: 2, name: 'La file de lecture est vide' })
		).toBeInTheDocument();
	});

	it('masque la barre now-playing pendant le montage et retire la règle au démontage', async () => {
		const fake = fakeEngine(ITEMS);
		const view = await renderPage(fake);

		const rule = () =>
			Array.from(document.head.querySelectorAll('style[data-queue-fullscreen]'))
				.map((element) => element.textContent ?? '')
				.join('\n');

		expect(rule()).toContain('now-playing-bar');
		expect(rule()).toContain('display:none');

		view.unmount();
		expect(rule()).toBe('');
	});
});
