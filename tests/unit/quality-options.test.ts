import { describe, expect, it } from 'bun:test';

import {
	VIDEO_BITRATE_CONFIGURATIONS,
	getVideoQualityOptions
} from '../../src/lib/playback/quality-options.js';

describe('options du menu Qualité', () => {
	it('reprend la liste de la référence, Auto en tête et sélectionné', () => {
		const options = getVideoQualityOptions({
			currentMaxBitrate: 140_000_000,
			isAutomaticBitrateEnabled: true,
			videoBitRate: 40_000_000,
			videoCodec: 'h264'
		});

		expect(options[0]).toEqual({ name: 'Auto', bitrate: 0, selected: true });
		// Source 40 Mbit/s : la liste s'arrête à 40 Mbps (plus l'option au-dessus,
		// 60 Mbps), jamais 80/120.
		expect(options.map((option) => option.name)).toEqual([
			'Auto',
			'60 Mbps',
			'40 Mbps',
			'20 Mbps',
			'15 Mbps',
			'10 Mbps',
			'8 Mbps',
			'6 Mbps',
			'4 Mbps',
			'3 Mbps',
			'1.5 Mbps',
			'720 kbps',
			'420 kbps'
		]);
	});

	it('majore le débit de référence des codecs efficaces sans dépasser 20 Mbit/s', () => {
		const h264 = getVideoQualityOptions({
			currentMaxBitrate: 0,
			isAutomaticBitrateEnabled: true,
			videoBitRate: 10_000_000,
			videoCodec: 'h264'
		});
		const hevc = getVideoQualityOptions({
			currentMaxBitrate: 0,
			isAutomaticBitrateEnabled: true,
			videoBitRate: 10_000_000,
			videoCodec: 'hevc'
		});

		// H.264 : 10 Mbit/s source → l'option au-dessus est 15 Mbps.
		expect(h264.map((option) => option.bitrate)).toEqual([
			0, 15_000_000, 10_000_000, 8_000_000, 6_000_000, 4_000_000, 3_000_000, 1_500_000, 720_000,
			420_000
		]);
		// HEVC : référence ×1,5 (15 Mbit/s) → l'option au-dessus est 20 Mbps.
		expect(hevc[1]?.bitrate).toBe(20_000_000);
		expect(hevc.map((option) => option.bitrate)).toContain(15_000_000);
	});

	it('sélectionne le premier palier sous le plafond quand la détection est coupée', () => {
		const options = getVideoQualityOptions({
			currentMaxBitrate: 4_000_000,
			isAutomaticBitrateEnabled: false,
			videoBitRate: 0,
			videoCodec: null
		});

		expect(options[0]?.selected).toBe(false);
		expect(options.find((option) => option.bitrate === 4_000_000)?.selected).toBe(true);
		expect(options.filter((option) => option.selected)).toHaveLength(1);
	});

	it('expose les 14 paliers de la référence, du 120 Mbps au 420 kbps', () => {
		expect(VIDEO_BITRATE_CONFIGURATIONS).toHaveLength(14);
		expect(VIDEO_BITRATE_CONFIGURATIONS[0]).toMatchObject({ bitrate: 120_000_000, maxHeight: 2160 });
		expect(VIDEO_BITRATE_CONFIGURATIONS.at(-1)).toMatchObject({
			bitrate: 420_000,
			maxHeight: 360
		});
	});
});
