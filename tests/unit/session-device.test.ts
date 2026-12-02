import { describe, expect, it } from 'bun:test';

import type { StorageLike } from '#lib/connection/index.js';
import {
	DEVICE_ID_STORAGE_KEY,
	DEVICE_NAME,
	generateDeviceId,
	readDeviceId,
	resetStoredDeviceId
} from '#lib/session/device.js';

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
	const values = new Map(Object.entries(initial));

	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
		removeItem: (key) => {
			values.delete(key);
		}
	};
}

describe('deviceId — format de la référence', () => {
	it('utilise la clé `_deviceId2` de jellyfin-web', () => {
		expect(DEVICE_ID_STORAGE_KEY).toBe('_deviceId2');
	});

	it('nomme l’appareil « Web Browser » comme la référence', () => {
		expect(DEVICE_NAME).toBe('Web Browser');
	});

	it('génère base64(UA|horodatage) avec `=` remplacé par `1`', () => {
		const now = 1_780_000_000_000;
		const userAgent = 'Mozilla/5.0 (Macintosh) TestBrowser/1.0';
		const expected = btoa(`${userAgent}|${now}`).replaceAll('=', '1');

		expect(generateDeviceId(userAgent, now)).toBe(expected);
	});

	it('lit et écrit l’identifiant brut, sans JSON', () => {
		const storage = memoryStorage();
		const id = generateDeviceId('UA', 42);

		const ensured = readDeviceId(storage, { userAgent: 'UA', now: () => 42 });

		expect(ensured).toBe(id);
		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBe(id);
	});

	it('réutilise un identifiant existant sans le régénérer', () => {
		const storage = memoryStorage({ [DEVICE_ID_STORAGE_KEY]: 'stable-id' });

		expect(readDeviceId(storage, { userAgent: 'UA', now: () => 42 })).toBe('stable-id');
		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBe('stable-id');
	});

	it('ne régénère que sur demande explicite', () => {
		const storage = memoryStorage({ [DEVICE_ID_STORAGE_KEY]: 'stable-id' });

		resetStoredDeviceId(storage);

		expect(storage.getItem(DEVICE_ID_STORAGE_KEY)).toBeNull();
		expect(readDeviceId(storage, { userAgent: 'UA', now: () => 99 })).not.toBe('stable-id');
	});

	it('reste identique après un rechargement complet du module', async () => {
		const storage = memoryStorage();
		const first = readDeviceId(storage, { userAgent: 'UA', now: () => 7 });

		const specifier = '../../src/lib/session/device.ts?restart=1';
		const fresh = (await import(specifier)) as typeof import('#lib/session/device.js');

		expect(fresh.readDeviceId(storage, { userAgent: 'UA', now: () => 8 })).toBe(first);
	});
});
