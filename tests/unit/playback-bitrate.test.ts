import { afterEach, describe, expect, it } from 'bun:test';

import { detectBitrate, resetBitrateCache } from '#lib/playback/index.js';

afterEach(() => {
	resetBitrateCache();
});

function transfer(fixedBytesPerSecond: number, requests: number[] = []) {
	let clock = 0;

	return {
		fetchBytes: async (size: number): Promise<ArrayBuffer> => {
			requests.push(size);
			clock += (size / fixedBytesPerSecond) * 1000;
			return new ArrayBuffer(size);
		},
		now: () => clock,
		requests
	};
}

describe('détection de bande passante — méthode jellyfin-web', () => {
	it('arrête la série dès que le débit passe sous le seuil et applique 0,7', async () => {
		const { fetchBytes, now, requests } = transfer(1_000_000);

		const bitrate = await detectBitrate({
			fetchBytes,
			now,
			isInNetwork: false
		});

		expect(requests).toEqual([500_000, 1_000_000]);
		expect(bitrate).toBe(5_600_000);
	});

	it('applique le plancher réseau local de 140 Mbit/s', async () => {
		const { fetchBytes, now } = transfer(1_000_000);

		const bitrate = await detectBitrate({
			fetchBytes,
			now,
			isInNetwork: true
		});

		expect(bitrate).toBe(140_000_000);
	});

	it('plafonne avec navigator.connection.downlinkMax quand il est connu', async () => {
		const { fetchBytes, now } = transfer(1_000_000);

		const bitrate = await detectBitrate({
			fetchBytes,
			now,
			isInNetwork: false,
			downlinkMaxMbps: 10
		});

		expect(bitrate).toBe(875_000);
	});

	it('met le résultat en cache une heure, comme la référence', async () => {
		const { fetchBytes, now, requests } = transfer(1_000_000);

		const first = await detectBitrate({ fetchBytes, now, isInNetwork: false });
		const second = await detectBitrate({ fetchBytes, now, isInNetwork: false });

		expect(second).toBe(first);
		expect(requests).toHaveLength(2);
	});

	it('ignore le cache quand force est demandé', async () => {
		const { fetchBytes, now, requests } = transfer(1_000_000);

		await detectBitrate({ fetchBytes, now, isInNetwork: false });
		await detectBitrate({ fetchBytes, now, isInNetwork: false, force: true });

		expect(requests).toHaveLength(4);
	});

	it('n’émet aucune requête BitrateTest en réseau local', async () => {
		const { fetchBytes, now, requests } = transfer(1_000_000);

		const bitrate = await detectBitrate({ fetchBytes, now, isInNetwork: true });

		expect(bitrate).toBe(140_000_000);
		expect(requests).toHaveLength(0);
	});

	it('force conserve la mesure explicite, même en réseau local', async () => {
		const { fetchBytes, now, requests } = transfer(1_000_000);

		await detectBitrate({ fetchBytes, now, isInNetwork: true, force: true });

		expect(requests).toEqual([500_000, 1_000_000]);
	});

	it('retombe sur le plancher réseau si la mesure échoue', async () => {
		const bitrate = await detectBitrate({
			fetchBytes: async () => {
				throw new Error('timeout');
			},
			now: () => 0,
			isInNetwork: true
		});

		expect(bitrate).toBe(140_000_000);
	});
});
