/**
 * Reproduire : `node scripts/gen-reference-device-profile.mjs`
 * Référence : `jellyfin/jellyfin-web@6d967b1e8b1662bcbe03d27c41f391dd3288fcae`
 * (`src/scripts/browserDeviceProfile.js`), capacités déclarées par
 * `tests/fixtures/playback/capabilities.ts`.
 */
import { describe, expect, it } from 'bun:test';

import { buildDeviceProfile } from '#lib/playback/index.js';
import referenceProfile from '../fixtures/playback/reference-device-profile.json';
import {
	createReferenceCapabilities,
	REFERENCE_PROFILE_OPTIONS
} from '../fixtures/playback/capabilities';

function serialize(profile: unknown): unknown {
	return JSON.parse(JSON.stringify(profile));
}

describe('DeviceProfile — parité avec jellyfin-web@6d967b1', () => {
	it('sérialise exactement le profil de référence pour les capacités déclarées', () => {
		const profile = buildDeviceProfile(createReferenceCapabilities(), REFERENCE_PROFILE_OPTIONS);

		expect(serialize(profile)).toEqual(referenceProfile);
	});

	it('dérive les codecs des réponses canPlayType, pas d’une liste figée', () => {
		const reference = createReferenceCapabilities();
		const withoutHevc = createReferenceCapabilities({}, (type) =>
			type.includes('hvc1') || type.includes('hev1') ? '' : reference.canPlayType(type)
		);

		const profile = buildDeviceProfile(withoutHevc, REFERENCE_PROFILE_OPTIONS);
		const mp4 = profile.DirectPlayProfiles?.find(
			(entry) => entry.Type === 'Video' && entry.Container === 'mp4,m4v'
		);

		expect(mp4?.VideoCodec).not.toContain('hevc');
		expect(mp4?.VideoCodec).toContain('h264');
	});

	it('n’annonce pas le rendu PGS quand la préférence est désactivée', () => {
		const profile = buildDeviceProfile(createReferenceCapabilities(), {
			...REFERENCE_PROFILE_OPTIONS
		});

		expect(profile.SubtitleProfiles?.map((entry) => entry.Format)).toEqual(['vtt', 'ass', 'ssa']);
	});

	it('annonce le rendu PGS uniquement quand la préférence et Canvas2D le permettent', () => {
		const profile = buildDeviceProfile(createReferenceCapabilities(), {
			...REFERENCE_PROFILE_OPTIONS,
			settings: { renderPgsSubtitles: true }
		});

		expect(profile.SubtitleProfiles?.map((entry) => entry.Format)).toContain('pgssub');
		expect(profile.SubtitleProfiles?.map((entry) => entry.Format)).toContain('vobsub');
	});

	it('retire tous les sous-titres externes quand le burn-in est forcé', () => {
		const profile = buildDeviceProfile(createReferenceCapabilities(), {
			...REFERENCE_PROFILE_OPTIONS,
			settings: { subtitleBurnIn: 'all' }
		});

		expect(profile.SubtitleProfiles).toEqual([]);
	});
});
