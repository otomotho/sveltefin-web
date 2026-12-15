import { describe, expect, it } from 'bun:test';

import {
	DEFAULT_HOME_SECTIONS,
	DEFAULT_SUBTITLE_APPEARANCE,
	HOME_SECTION_TYPES,
	LAYOUT_MODES,
	MEDIA_SEGMENT_TYPES,
	SEGMENT_ACTIONS,
	SUBTITLE_MODES,
	automaticBitratePref,
	createPrefsStore,
	homeSectionPref,
	landingPref,
	prefs,
	segmentActionPref,
	storageKeyFor,
	streamingBitratePref,
	type PrefDefinition
} from '#lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';

const USER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function asUnknownPref<T>(pref: PrefDefinition<T>): PrefDefinition<unknown> {
	return pref as unknown as PrefDefinition<unknown>;
}

interface PrefCase {
	readonly name: string;
	readonly pref: PrefDefinition<unknown>;
	readonly value: unknown;
	readonly key: string;
	readonly stored: string;
}

const USER_CASES: readonly PrefCase[] = [
	{ name: 'dateTimeLocale', pref: asUnknownPref(prefs.dateTimeLocale), value: 'fr-FR', key: `${USER}-datetimelocale`, stored: 'fr-FR' },
	{ name: 'theme', pref: asUnknownPref(prefs.theme), value: 'catppuccin-mocha', key: `${USER}-appTheme`, stored: 'catppuccin-mocha' },
	{ name: 'dashboardTheme', pref: asUnknownPref(prefs.dashboardTheme), value: 'dark', key: `${USER}-dashboardTheme`, stored: 'dark' },
	{ name: 'screensaver', pref: asUnknownPref(prefs.screensaver), value: 'none', key: `${USER}-screensaver`, stored: 'none' },
	{ name: 'backdropScreensaverInterval', pref: asUnknownPref(prefs.backdropScreensaverInterval), value: 10, key: `${USER}-backdropScreensaverInterval`, stored: '10' },
	{ name: 'slideshowInterval', pref: asUnknownPref(prefs.slideshowInterval), value: 8, key: `${USER}-slideshowInterval`, stored: '8' },
	{ name: 'screensaverTime', pref: asUnknownPref(prefs.screensaverTime), value: 240, key: `${USER}-screensaverTime`, stored: '240' },
	{ name: 'libraryPageSize', pref: asUnknownPref(prefs.libraryPageSize), value: 50, key: `${USER}-libraryPageSize`, stored: '50' },
	{ name: 'maxDaysForNextUp', pref: asUnknownPref(prefs.maxDaysForNextUp), value: 90, key: `${USER}-maxDaysForNextUp`, stored: '90' },
	{ name: 'enableRewatchingInNextUp', pref: asUnknownPref(prefs.enableRewatchingInNextUp), value: true, key: `${USER}-enableRewatchingInNextUp`, stored: 'true' },
	{ name: 'useEpisodeImagesInNextUpAndResume', pref: asUnknownPref(prefs.useEpisodeImagesInNextUpAndResume), value: true, key: `${USER}-useEpisodeImagesInNextUpAndResume`, stored: 'true' },
	{ name: 'themeSongs', pref: asUnknownPref(prefs.themeSongs), value: true, key: `${USER}-enableThemeSongs`, stored: 'true' },
	{ name: 'themeVideos', pref: asUnknownPref(prefs.themeVideos), value: false, key: `${USER}-enableThemeVideos`, stored: 'false' },
	{ name: 'fastFadein', pref: asUnknownPref(prefs.fastFadein), value: false, key: `${USER}-fastFadein`, stored: 'false' },
	{ name: 'blurhash', pref: asUnknownPref(prefs.blurhash), value: false, key: `${USER}-blurhash`, stored: 'false' },
	{ name: 'backdrops', pref: asUnknownPref(prefs.backdrops), value: true, key: `${USER}-enableBackdrops`, stored: 'true' },
	{ name: 'detailsBanner', pref: asUnknownPref(prefs.detailsBanner), value: false, key: `${USER}-detailsBanner`, stored: 'false' },
	{ name: 'disableCustomCss', pref: asUnknownPref(prefs.disableCustomCss), value: true, key: `${USER}-disableCustomCss`, stored: 'true' },
	{ name: 'customCss', pref: asUnknownPref(prefs.customCss), value: 'body{color:red}', key: `${USER}-customCss`, stored: 'body{color:red}' },
	{ name: 'tvhome', pref: asUnknownPref(prefs.tvhome), value: 'horizontal', key: `${USER}-tvhome`, stored: 'horizontal' },
	{ name: 'allowedAudioChannels', pref: asUnknownPref(prefs.allowedAudioChannels), value: '2', key: `${USER}-allowedAudioChannels`, stored: '2' },
	{ name: 'preferFmp4HlsContainer', pref: asUnknownPref(prefs.preferFmp4HlsContainer), value: false, key: `${USER}-preferFmp4HlsContainer`, stored: 'false' },
	{ name: 'limitSegmentLength', pref: asUnknownPref(prefs.limitSegmentLength), value: true, key: `${USER}-limitSegmentLength`, stored: 'true' },
	{ name: 'cinemaMode', pref: asUnknownPref(prefs.cinemaMode), value: false, key: `${USER}-enableCinemaMode`, stored: 'false' },
	{ name: 'audioNormalization', pref: asUnknownPref(prefs.audioNormalization), value: 'None', key: `${USER}-selectAudioNormalization`, stored: 'None' },
	{ name: 'nextVideoInfoOverlay', pref: asUnknownPref(prefs.nextVideoInfoOverlay), value: false, key: `${USER}-enableNextVideoInfoOverlay`, stored: 'false' },
	{ name: 'videoRemainingTime', pref: asUnknownPref(prefs.videoRemainingTime), value: false, key: `${USER}-enableVideoRemainingTime`, stored: 'false' },
	{ name: 'skipBackLength', pref: asUnknownPref(prefs.skipBackLength), value: 15000, key: `${USER}-skipBackLength`, stored: '15000' },
	{ name: 'skipForwardLength', pref: asUnknownPref(prefs.skipForwardLength), value: 45000, key: `${USER}-skipForwardLength`, stored: '45000' },
	{ name: 'stillWatchingPrompt', pref: asUnknownPref(prefs.stillWatchingPrompt), value: 'default', key: `${USER}-stillWatchingPrompt`, stored: 'default' },
	{
		name: 'subtitleAppearance',
		pref: asUnknownPref(prefs.subtitleAppearance),
		value: { ...DEFAULT_SUBTITLE_APPEARANCE, textSize: 'large', subtitleStyling: 'Custom' },
		key: `${USER}-localplayersubtitleappearance3`,
		stored: JSON.stringify({ ...DEFAULT_SUBTITLE_APPEARANCE, textSize: 'large', subtitleStyling: 'Custom' })
	}
];

const APP_CASES: readonly PrefCase[] = [
	{ name: 'layout', pref: asUnknownPref(prefs.layout), value: 'tv', key: 'layout', stored: 'tv' },
	{ name: 'enableDts', pref: asUnknownPref(prefs.enableDts), value: true, key: 'enableDts', stored: 'true' },
	{ name: 'enableTrueHd', pref: asUnknownPref(prefs.enableTrueHd), value: true, key: 'enableTrueHd', stored: 'true' },
	{ name: 'enableHi10p', pref: asUnknownPref(prefs.enableHi10p), value: true, key: 'enableHi10p', stored: 'true' },
	{ name: 'disableVbrAudio', pref: asUnknownPref(prefs.disableVbrAudio), value: true, key: 'disableVbrAudio', stored: 'true' },
	{ name: 'alwaysRemuxFlac', pref: asUnknownPref(prefs.alwaysRemuxFlac), value: true, key: 'alwaysRemuxFlac', stored: 'true' },
	{ name: 'alwaysRemuxMp3', pref: asUnknownPref(prefs.alwaysRemuxMp3), value: true, key: 'alwaysRemuxMp3', stored: 'true' },
	{ name: 'preferredTranscodeVideoCodec', pref: asUnknownPref(prefs.preferredTranscodeVideoCodec), value: 'h264', key: 'preferredTranscodeVideoCodec', stored: 'h264' },
	{ name: 'preferredTranscodeVideoAudioCodec', pref: asUnknownPref(prefs.preferredTranscodeVideoAudioCodec), value: 'aac', key: 'preferredTranscodeVideoAudioCodec', stored: 'aac' },
	{ name: 'limitSupportedVideoResolution', pref: asUnknownPref(prefs.limitSupportedVideoResolution), value: true, key: 'limitSupportedVideoResolution', stored: 'true' },
	{ name: 'maxVideoWidth', pref: asUnknownPref(prefs.maxVideoWidth), value: 1920, key: 'maxVideoWidth', stored: '1920' },
	{ name: 'externalPlayers', pref: asUnknownPref(prefs.externalPlayers), value: true, key: 'enableSystemExternalPlayers', stored: 'true' },
	{ name: 'chromecastBitrate', pref: asUnknownPref(prefs.chromecastBitrate), value: 8000000, key: 'chromecastBitrate1', stored: '8000000' },
	{ name: 'subtitleBurnIn', pref: asUnknownPref(prefs.subtitleBurnIn), value: 'all', key: 'subtitleburnin', stored: 'all' },
	{ name: 'subtitleRenderPgs', pref: asUnknownPref(prefs.subtitleRenderPgs), value: true, key: 'subtitlerenderpgs', stored: 'true' },
	{ name: 'alwaysBurnInSubtitleWhenTranscoding', pref: asUnknownPref(prefs.alwaysBurnInSubtitleWhenTranscoding), value: true, key: 'alwaysBurnInSubtitleWhenTranscoding', stored: 'true' },
	{ name: 'gamepad', pref: asUnknownPref(prefs.gamepad), value: true, key: 'enableGamepad', stored: 'true' },
	{ name: 'smoothScroll', pref: asUnknownPref(prefs.smoothScroll), value: true, key: 'enableSmoothScroll', stored: 'true' }
];

describe('clés de préférences — formes exactes de la référence', () => {
	for (const testCase of USER_CASES) {
		it(`round-trip utilisateur : ${testCase.name} → ${testCase.key}`, () => {
			const storage = memoryStorage();
			const store = createPrefsStore({ storage, userId: USER });

			const applied = store.set(testCase.pref, testCase.value);

			expect(applied).toEqual(testCase.value);
			expect(storage.getItem(testCase.key)).toBe(testCase.stored);
			expect(storage.getItem(testCase.pref.key)).toBeNull();

			const reloaded = createPrefsStore({ storage, userId: USER });
			expect(reloaded.get(testCase.pref)).toEqual(testCase.value);
		});
	}

	for (const testCase of APP_CASES) {
		it(`round-trip application : ${testCase.name} → ${testCase.key}`, () => {
			const storage = memoryStorage();
			const store = createPrefsStore({ storage, userId: USER });

			store.set(testCase.pref, testCase.value);

			expect(storage.getItem(testCase.key)).toBe(testCase.stored);
			expect(storage.getItem(`${USER}-${testCase.key}`)).toBeNull();

			const reloaded = createPrefsStore({ storage, userId: USER });
			expect(reloaded.get(testCase.pref)).toEqual(testCase.value);
		});
	}
});

describe('préférences dynamiques (sections, qualité, segments)', () => {
	it('numérote les sections de la page d’accueil de 0 à 9', () => {
		expect(HOME_SECTION_TYPES).toContain('smalllibrarytiles');
		expect(DEFAULT_HOME_SECTIONS).toHaveLength(10);

		for (let index = 0; index < 10; index += 1) {
			const storage = memoryStorage();
			const store = createPrefsStore({ storage, userId: USER });
			const pref = homeSectionPref(index);

			store.set(pref, 'resume');

			expect(storage.getItem(`${USER}-homesection${index}`)).toBe('resume');
			expect(createPrefsStore({ storage, userId: USER }).get(pref)).toBe('resume');
			expect(store.get(homeSectionPref(index))).toBe('resume');
		}
	});

	it('garde la clé `landing-<id>` de la référence', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });
		const pref = landingPref('f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0');

		store.set(pref, 'favorites');

		expect(storage.getItem(`${USER}-landing-f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0`)).toBe('favorites');
		expect(createPrefsStore({ storage, userId: USER }).get(pref)).toBe('favorites');
	});

	it('écrit les débits sous `maxbitrate-<type>-<inNetwork>`', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });

		store.set(streamingBitratePref('Video', true), 12000000);
		store.set(streamingBitratePref('Video', false), 4000000);
		store.set(streamingBitratePref('Audio', false), 320000);

		expect(storage.getItem('maxbitrate-Video-true')).toBe('12000000');
		expect(storage.getItem('maxbitrate-Video-false')).toBe('4000000');
		expect(storage.getItem('maxbitrate-Audio-false')).toBe('320000');
	});

	it('force le direct-play audio local, comme la référence', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });
		const bitrate = streamingBitratePref('Audio', true);
		const automatic = automaticBitratePref('Audio', true);

		expect(store.set(bitrate, 999)).toBe(150000000);
		expect(store.set(automatic, false)).toBe(true);
		expect(storage.getItem('maxbitrate-Audio-true')).toBeNull();
		expect(storage.getItem('enableautobitratebitrate-Audio-true')).toBeNull();
		expect(store.get(bitrate)).toBe(150000000);
		expect(store.get(automatic)).toBe(true);
	});

	it('écrit la détection automatique sous `enableautobitratebitrate-<type>-<inNetwork>`', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });

		store.set(automaticBitratePref('Video', true), false);

		expect(storage.getItem('enableautobitratebitrate-Video-true')).toBe('false');
		expect(createPrefsStore({ storage, userId: USER }).get(automaticBitratePref('Video', true))).toBe(
			false
		);
	});

	it('garde `segmentTypeAction__<Type>` et ses défauts Intro/Outro', () => {
		expect(MEDIA_SEGMENT_TYPES).toEqual(['Intro', 'Preview', 'Recap', 'Commercial', 'Outro']);

		for (const type of MEDIA_SEGMENT_TYPES) {
			const storage = memoryStorage();
			const store = createPrefsStore({ storage, userId: USER });
			const pref = segmentActionPref(type);

			expect(store.get(pref)).toBe(type === 'Intro' || type === 'Outro' ? 'AskToSkip' : 'None');

			store.set(pref, 'Skip');
			expect(storage.getItem(`${USER}-segmentTypeAction__${type}`)).toBe('Skip');
			expect(createPrefsStore({ storage, userId: USER }).get(pref)).toBe('Skip');
		}

		expect(SEGMENT_ACTIONS).toEqual(['None', 'AskToSkip', 'Skip']);
	});
});

describe('défauts et valeurs inconnues', () => {
	it('sert les défauts de la référence sans écrire au chargement', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });

		for (const testCase of [...USER_CASES, ...APP_CASES]) {
			expect(store.get(testCase.pref)).toEqual(testCase.pref.defaultValue);
		}

		expect(store.get(prefs.subtitleAppearance)).toEqual(DEFAULT_SUBTITLE_APPEARANCE);
		expect(store.get(prefs.subtitleMode)).toBe('');
		expect(store.get(prefs.audioLanguagePreference)).toBe('');
		expect(store.get(prefs.orderedViews)).toEqual([]);
		expect(store.get(prefs.hidePlayedInLatest)).toBe(false);
		expect(storage.writes).toBe(0);
	});

	it('retombe sur le défaut pour un booléen, un nombre et un JSON invalides', () => {
		const storage = memoryStorage({
			[`${USER}-enableThemeSongs`]: 'yes',
			[`${USER}-skipForwardLength`]: 'beaucoup',
			[`${USER}-slideshowInterval`]: '0',
			[`${USER}-localplayersubtitleappearance3`]: '{',
			[`${USER}-homesection0`]: 'section-inconnue',
			[`${USER}-subtitleMode`]: 'Inconnu',
			'maxbitrate-Video-true': '0',
			'layout': 'hologramme'
		});
		const store = createPrefsStore({ storage, userId: USER });

		expect(store.get(prefs.themeSongs)).toBe(false);
		expect(store.get(prefs.skipForwardLength)).toBe(30000);
		expect(store.get(prefs.slideshowInterval)).toBe(5);
		expect(store.get(prefs.subtitleAppearance)).toEqual(DEFAULT_SUBTITLE_APPEARANCE);
		expect(store.get(homeSectionPref(0))).toBe(DEFAULT_HOME_SECTIONS[0]);
		expect(store.get(prefs.subtitleMode)).toBe('');
		expect(store.get(streamingBitratePref('Video', true))).toBe(1500000);
		expect(store.get(prefs.layout)).toBe('');
	});

	it('normalise les champs inconnus de l’apparence des sous-titres', () => {
		const storage = memoryStorage({
			[`${USER}-localplayersubtitleappearance3`]: JSON.stringify({
				textSize: 'gigantesque',
				textWeight: 'gras',
				verticalPosition: 99,
				aspectMode: 'zoom'
			})
		});
		const store = createPrefsStore({ storage, userId: USER });

		expect(store.get(prefs.subtitleAppearance)).toEqual(DEFAULT_SUBTITLE_APPEARANCE);
	});

	it('conserve les couleurs CSS valides de l’apparence des sous-titres', () => {
		const validColors = [
			'#fff',
			'#ffff00',
			'#000000',
			'#00000099',
			'transparent',
			'rgb(255, 0, 0)',
			'rgba(0, 0, 0, 0.5)',
			'hsl(120, 100%, 50%)',
			'hsla(120, 50%, 50%, 0.25)'
		];

		for (const color of validColors) {
			const storage = memoryStorage({
				[`${USER}-localplayersubtitleappearance3`]: JSON.stringify({
					...DEFAULT_SUBTITLE_APPEARANCE,
					textColor: color,
					textBackground: color
				})
			});
			const appearance = createPrefsStore({ storage, userId: USER }).get(prefs.subtitleAppearance);

			expect(appearance.textColor).toBe(color);
			expect(appearance.textBackground).toBe(color);
		}
	});

	it('remplace les couleurs CSS invalides de l’apparence des sous-titres par les défauts', () => {
		const invalidColors = [
			'red;position:fixed;inset:0',
			'#fff;position:fixed;inset:0',
			'rgb(255, 0, 0);position:fixed;inset:0',
			'rgba(0, 0, 0, 0.5);inset:0',
			'hsl(120, 100%, 50%);inset:0',
			'rgb(300, 0, 0)',
			'hsl(120, 50%, 50%',
			'#12345',
			'not-a-color',
			'url(javascript:alert(1))',
			''
		];

		for (const color of invalidColors) {
			const storage = memoryStorage({
				[`${USER}-localplayersubtitleappearance3`]: JSON.stringify({
					...DEFAULT_SUBTITLE_APPEARANCE,
					textColor: color,
					textBackground: color
				})
			});
			const appearance = createPrefsStore({ storage, userId: USER }).get(prefs.subtitleAppearance);

			expect(appearance.textColor).toBe(DEFAULT_SUBTITLE_APPEARANCE.textColor);
			expect(appearance.textBackground).toBe(DEFAULT_SUBTITLE_APPEARANCE.textBackground);
		}
	});

	it('valide textColor et textBackground séparément', () => {
		const storage = memoryStorage({
			[`${USER}-localplayersubtitleappearance3`]: JSON.stringify({
				textColor: '#ffff00;position:fixed;inset:0',
				textBackground: '#00000099'
			})
		});
		const appearance = createPrefsStore({ storage, userId: USER }).get(prefs.subtitleAppearance);

		expect(appearance.textColor).toBe(DEFAULT_SUBTITLE_APPEARANCE.textColor);
		expect(appearance.textBackground).toBe('#00000099');
	});

	it('expose les modes et valeurs autorisés de la référence', () => {
		expect(SUBTITLE_MODES).toEqual(['Default', 'Smart', 'OnlyForced', 'Always', 'None']);
		expect(LAYOUT_MODES).toContain('desktop-legacy');
	});

	it('préfixe avec l’utilisateur seulement quand il est connu', () => {
		const pref = prefs.themeSongs;

		expect(storageKeyFor(pref, USER)).toBe(`${USER}-enableThemeSongs`);
		expect(storageKeyFor(pref, null)).toBe('enableThemeSongs');
		expect(storageKeyFor(prefs.gamepad, USER)).toBe('enableGamepad');
	});
});

describe('clés serveur `/Users/Configuration`', () => {
	it('hydrate les valeurs serveur typées sans écrire dans localStorage', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: USER });

		store.hydrateUserConfiguration({
			SubtitleMode: 'Smart',
			SubtitleLanguagePreference: 'fre',
			AudioLanguagePreference: 'eng',
			PlayDefaultAudioTrack: true,
			EnableNextEpisodeAutoPlay: true,
			RememberAudioSelections: true,
			RememberSubtitleSelections: true,
			DisplayMissingEpisodes: true,
			HidePlayedInLatest: true,
			OrderedViews: ['b', 'a'],
			GroupedFolders: ['g'],
			MyMediaExcludes: ['m'],
			LatestItemsExcludes: ['l']
		});

		expect(store.get(prefs.subtitleMode)).toBe('Smart');
		expect(store.get(prefs.subtitleLanguagePreference)).toBe('fre');
		expect(store.get(prefs.audioLanguagePreference)).toBe('eng');
		expect(store.get(prefs.playDefaultAudioTrack)).toBe(true);
		expect(store.get(prefs.nextEpisodeAutoPlay)).toBe(true);
		expect(store.get(prefs.rememberAudioSelections)).toBe(true);
		expect(store.get(prefs.rememberSubtitleSelections)).toBe(true);
		expect(store.get(prefs.displayMissingEpisodes)).toBe(true);
		expect(store.get(prefs.hidePlayedInLatest)).toBe(true);
		expect(store.get(prefs.orderedViews)).toEqual(['b', 'a']);
		expect(store.get(prefs.groupedFolders)).toEqual(['g']);
		expect(store.get(prefs.myMediaExcludes)).toEqual(['m']);
		expect(store.get(prefs.latestItemsExcludes)).toEqual(['l']);
		expect(storage.writes).toBe(0);
	});

	it('tolère les types serveur inattendus et garde les défauts', () => {
		const store = createPrefsStore({ storage: memoryStorage(), userId: USER });

		store.hydrateUserConfiguration({
			SubtitleMode: 'Inconnu',
			OrderedViews: 'pas-un-tableau',
			HidePlayedInLatest: 'oui',
			AudioLanguagePreference: 42
		});

		expect(store.get(prefs.subtitleMode)).toBe('');
		expect(store.get(prefs.orderedViews)).toEqual([]);
		expect(store.get(prefs.hidePlayedInLatest)).toBe(false);
		expect(store.get(prefs.audioLanguagePreference)).toBe('');
	});
});
