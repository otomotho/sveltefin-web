import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';

import { createPrefsStore, homeSectionPref, prefs } from '#lib/prefs/index.js';
import PrefsWitness from '../fixtures/PrefsWitness.svelte';
import { memoryStorage } from '../helpers/memory-storage';

const USER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

describe('store de préférences consommé par les runes Svelte 5', () => {
	it('réexécute un `$derived` quand une préférence change', async () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });
		const view = render(PrefsWitness, { store });

		expect(view.getByTestId('songs').textContent).toBe('false');

		store.set(prefs.themeSongs, true);
		await tick();

		expect(view.getByTestId('songs').textContent).toBe('true');

		store.set(homeSectionPref(0), 'resume');
		await tick();

		expect(view.getByTestId('sections').textContent).toBe('resume,resume,resumeaudio');
	});
});
