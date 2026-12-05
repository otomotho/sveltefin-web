/**
 * Reproduire : `node scripts/gen-reference-device-profile.mjs`
 * Référence : `jellyfin/jellyfin-web@6d967b1e8b1662bcbe03d27c41f391dd3288fcae`
 * (`src/scripts/browserDeviceProfile.js`), capacités déclarées par
 * `tests/fixtures/playback/capabilities.ts`.
 *
 * Les cas Firefox/MKV et MP2/Tizen couvrent la dérive `6d967b1 → 4be956d`
 * (issue #210) : le builder de référence a été relu à `4be956d` pour eux.
 */
import { describe, expect, it } from 'bun:test';

import {
	buildDeviceProfile,
	type PlatformCapabilities,
	type PlaybackDeviceProfile
} from '#lib/playback/index.js';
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

describe('DeviceProfile — MKV et MP2 dans MKV (dérive 6d967b1 → 4be956d)', () => {
	function profileFor(platform: PlatformCapabilities): PlaybackDeviceProfile {
		return buildDeviceProfile(createReferenceCapabilities({ platform }), REFERENCE_PROFILE_OPTIONS);
	}

	function mkvVideo(profile: PlaybackDeviceProfile) {
		return profile.DirectPlayProfiles?.find(
			(entry) => entry.Type === 'Video' && entry.Container === 'mkv'
		);
	}

	function mkvAudioCodecs(platform: PlatformCapabilities): string[] {
		return (mkvVideo(profileFor(platform))?.AudioCodec ?? '').split(',').filter(Boolean);
	}

	it('accepte le MKV en direct sur Firefox 160', () => {
		// La référence ne bloque plus toutes les versions de Firefox, seulement
		// celles antérieures à 160 (jellyfin#15521 corrigé, cf. 4be956d).
		const platform: PlatformCapabilities = {
			firefox: true,
			firefoxVersion: 160,
			versionMajor: 160,
			osx: true
		};

		expect(mkvVideo(profileFor(platform))).toBeDefined();
	});

	it('refuse toujours le MKV sur Firefox 159', () => {
		const platform: PlatformCapabilities = {
			firefox: true,
			firefoxVersion: 159,
			versionMajor: 159,
			osx: true
		};

		expect(mkvVideo(profileFor(platform))).toBeUndefined();
	});

	it('n’annonce MP2 dans le MKV que sur Tizen', () => {
		// Tizen lit le MP2 dans un MKV ; Chromium et Firefox non, et webOS n'est
		// pas Tizen : `mkvAudioCodecs` ne doit plus recevoir `mp2` pour lui.
		const tizen: PlatformCapabilities = { tizen: true, tizenVersion: 6, versionMajor: 120 };
		const webos: PlatformCapabilities = { web0s: true, web0sVersion: 6, versionMajor: 120 };

		expect(mkvVideo(profileFor(tizen))).toBeDefined();
		expect(mkvAudioCodecs(tizen)).toContain('mp2');

		expect(mkvVideo(profileFor(webos))).toBeDefined();
		expect(mkvAudioCodecs(webos)).not.toContain('mp2');
	});
});
