import { describe, expect, it } from 'bun:test';

import {
	createPrefsStore,
	homeSectionPref,
	prefs,
	type PrefChangeEvent,
	type PrefsSyncAdapter,
	type PrefsSyncEntry
} from '#lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';

const USER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

class RecordingSync implements PrefsSyncAdapter {
	readonly calls: PrefsSyncEntry[][] = [];
	failNext = false;

	push(entries: readonly PrefsSyncEntry[]): void {
		this.calls.push([...entries]);
		if (this.failNext) {
			this.failNext = false;
			throw new Error('sync indisponible');
		}
	}

	get entries(): PrefsSyncEntry[] {
		return this.calls.flat();
	}
}

describe('synchronisation serveur débouncée', () => {
	it('n’appelle pas le serveur au chargement ni à l’hydratation', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER, sync });

		store.get(prefs.themeSongs);
		store.hydrateCustomPrefs({ homesection0: 'resume' });
		store.hydrateUserConfiguration({ SubtitleMode: 'Smart' });
		await sleep(60);

		expect(sync.calls).toEqual([]);
	});

	it('regroupe les écritures dans un seul envoi après le délai', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 20
		});

		store.set(prefs.skipForwardLength, 45000);
		store.set(homeSectionPref(0), 'resume');
		store.set(prefs.nextVideoInfoOverlay, false);

		expect(sync.calls).toEqual([]);
		await sleep(60);

		expect(sync.calls).toHaveLength(1);
		expect(sync.entries.map((entry) => entry.name).sort()).toEqual(
			['enableNextVideoInfoOverlay', 'homesection0', 'skipForwardLength'].sort()
		);
		expect(sync.entries.every((entry) => entry.target === 'customPrefs')).toBe(true);
		expect(sync.entries.find((entry) => entry.name === 'skipForwardLength')?.value).toBe('45000');
	});

	it('ne synchronise que les clés qui existent côté serveur', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 5
		});

		store.set(prefs.themeSongs, false);
		store.set(prefs.enableDts, true);
		store.set(prefs.skipBackLength, 5000);

		await sleep(30);

		expect(sync.entries).toHaveLength(1);
		expect(sync.entries[0]?.name).toBe('skipBackLength');
	});

	it('envoie les champs `/Users/Configuration` avec leur valeur typée', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 5
		});

		store.set(prefs.subtitleMode, 'Smart');
		store.set(prefs.orderedViews, ['a', 'b']);

		await sleep(30);

		expect(sync.entries).toEqual([
			{ name: 'SubtitleMode', target: 'userConfig', value: 'Smart' },
			{ name: 'OrderedViews', target: 'userConfig', value: ['a', 'b'] }
		]);
	});

	it('fusionne deux écritures de la même clé en gardant la dernière', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 20
		});

		store.set(prefs.skipForwardLength, 15000);
		store.set(prefs.skipForwardLength, 45000);

		await sleep(60);

		expect(sync.calls).toHaveLength(1);
		expect(sync.entries).toHaveLength(1);
		expect(sync.entries[0]?.value).toBe('45000');
	});

	it('flush() envoie immédiatement et ne laisse pas de minuteur', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 1000
		});

		store.set(homeSectionPref(0), 'nextup');
		await store.flush();

		expect(sync.entries.map((entry) => entry.name)).toEqual(['homesection0']);
		await store.flush();
		expect(sync.calls).toHaveLength(1);
	});

	it('absorbe une erreur serveur sans casser le store', async () => {
		const sync = new RecordingSync();
		sync.failNext = true;
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 5
		});

		store.set(prefs.skipBackLength, 5000);
		await sleep(30);

		expect(store.get(prefs.skipBackLength)).toBe(5000);
		expect(store.lastSyncError).toBeInstanceOf(Error);
	});

	it('annule l’envoi en attente quand l’utilisateur change', async () => {
		const sync = new RecordingSync();
		const store = createPrefsStore({
			storage: memoryStorage(),
			userId: USER,
			sync,
			debounceMs: 20
		});

		store.set(prefs.skipBackLength, 5000);
		store.setUser('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
		await sleep(60);

		expect(sync.calls).toEqual([]);
	});
});

describe('événements de changement', () => {
	it('notifie les abonnés avec la valeur précédente et la nouvelle', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });
		const events: PrefChangeEvent[] = [];
		const unsubscribe = store.subscribe((event) => events.push(event));

		store.set(prefs.themeSongs, true);
		store.set(prefs.skipBackLength, 5000);

		expect(events).toEqual([
			{ pref: 'enableThemeSongs', value: true, previous: false },
			{ pref: 'skipBackLength', value: 5000, previous: 10000 }
		]);

		unsubscribe();
		store.set(prefs.themeSongs, false);
		expect(events).toHaveLength(2);
	});

	it('n’émet pas d’événement quand la valeur ne change pas', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });
		const events: PrefChangeEvent[] = [];
		store.subscribe((event) => events.push(event));

		store.set(prefs.themeSongs, false);
		store.set(prefs.skipBackLength, 10000);

		expect(events).toEqual([]);
	});

	it('émet un événement à l’hydratation serveur', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });
		const events: PrefChangeEvent[] = [];
		store.subscribe((event) => events.push(event));

		store.hydrateCustomPrefs({ homesection0: 'resume' });

		expect(events).toEqual([{ pref: 'homesection0', value: 'resume', previous: 'smalllibrarytiles' }]);
	});

	it('expose une version réactive qui ne bouge qu’aux vrais changements', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });
		const initial = store.version;

		store.set(prefs.themeSongs, false);
		expect(store.version).toBe(initial);

		store.set(prefs.themeSongs, true);
		expect(store.version).toBe(initial + 1);
		store.hydrateCustomPrefs({ homesection0: 'resume' });
		expect(store.version).toBe(initial + 2);
	});
});
