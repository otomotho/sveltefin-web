import { describe, expect, it } from 'bun:test';

import {
	createMediaListSelection,
	type MediaListBulkAction
} from '../../src/lib/media-list/selection.svelte.js';

const IDS = ['a', 'b', 'c'];

describe('sélection de la vue liste', () => {
	it('aucune, partielle puis complète', () => {
		const selection = createMediaListSelection();

		expect(selection.count).toBe(0);
		expect(selection.stateFor(IDS)).toBe('none');

		selection.toggle('b');
		expect(selection.isSelected('b')).toBe(true);
		expect(selection.count).toBe(1);
		expect(selection.stateFor(IDS)).toBe('some');

		selection.selectAll(IDS);
		expect(selection.count).toBe(3);
		expect(selection.stateFor(IDS)).toBe('all');
		expect(selection.ids).toEqual(IDS);

		selection.toggle('b');
		expect(selection.stateFor(IDS)).toBe('some');

		selection.selectAll(IDS);
		selection.clear();
		expect(selection.count).toBe(0);
		expect(selection.stateFor(IDS)).toBe('none');
	});

	it('réagit à une case cochée explicitement', () => {
		const selection = createMediaListSelection();

		selection.setSelected('a', true);
		expect(selection.isSelected('a')).toBe(true);
		selection.setSelected('a', false);
		expect(selection.isSelected('a')).toBe(false);
	});

	it('expose l’API d’action de masse sans la brancher (#43)', () => {
		const calls: Array<{ action: MediaListBulkAction; ids: readonly string[] }> = [];
		const selection = createMediaListSelection({
			onAction: (action, ids) => calls.push({ action, ids })
		});

		selection.selectAll(['a', 'c']);
		const ids = selection.run('favorite');

		expect(ids).toEqual(['a', 'c']);
		expect(calls).toEqual([{ action: 'favorite', ids: ['a', 'c'] }]);
	});

	it('ne déclenche aucune action sans sélection', () => {
		const calls: MediaListBulkAction[] = [];
		const selection = createMediaListSelection({
			onAction: (action) => calls.push(action)
		});

		expect(selection.run('played')).toEqual([]);
		expect(calls).toEqual([]);
	});
});
