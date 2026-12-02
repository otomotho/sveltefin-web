import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { createPrefsStore, homeSectionPref, landingPref, prefs } from '#lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';

const USER_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const USER_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const referenceStorage = JSON.parse(
	readFileSync(
		fileURLToPath(new URL('../fixtures/jellyfin-web-prefs.json', import.meta.url)),
		'utf8'
	)
) as Record<string, string>;

function seededStorage() {
	return memoryStorage(referenceStorage);
}

describe('migration d’un localStorage jellyfin-web (plusieurs utilisateurs)', () => {
	it('lit les préférences de l’utilisateur A sans perdre une seule clé', () => {
		const storage = seededStorage();
		const before = storage.snapshot();
		const store = createPrefsStore({ storage, userId: USER_A });

		expect(store.get(prefs.theme)).toBe('catppuccin-mocha');
		expect(store.get(prefs.dateTimeLocale)).toBe('fr-FR');
		expect(store.get(prefs.themeSongs)).toBe(true);
		expect(store.get(prefs.dashboardTheme)).toBe('dark');
		expect(store.get(prefs.screensaver)).toBe('none');
		expect(store.get(prefs.backdropScreensaverInterval)).toBe(10);
		expect(store.get(prefs.slideshowInterval)).toBe(8);
		expect(store.get(prefs.screensaverTime)).toBe(240);
		expect(store.get(prefs.libraryPageSize)).toBe(50);
		expect(store.get(prefs.maxDaysForNextUp)).toBe(90);
		expect(store.get(prefs.enableRewatchingInNextUp)).toBe(true);
		expect(store.get(prefs.useEpisodeImagesInNextUpAndResume)).toBe(true);
		expect(store.get(prefs.fastFadein)).toBe(false);
		expect(store.get(prefs.detailsBanner)).toBe(false);
		expect(store.get(prefs.customCss)).toBe('body{color:red}');
		expect(store.get(prefs.tvhome)).toBe('horizontal');
		expect(store.get(homeSectionPref(0))).toBe('resume');
		expect(store.get(homeSectionPref(1))).toBe('latestmedia');
		expect(store.get(homeSectionPref(2))).toBe('resumeaudio');
		expect(store.get(landingPref('f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0'))).toBe('favorites');
		expect(store.get(prefs.allowedAudioChannels)).toBe('2');
		expect(store.get(prefs.cinemaMode)).toBe(false);
		expect(store.get(prefs.audioNormalization)).toBe('None');
		expect(store.get(prefs.skipBackLength)).toBe(15000);
		expect(store.get(prefs.skipForwardLength)).toBe(45000);
		expect(store.get(prefs.stillWatchingPrompt)).toBe('default');
		expect(store.get(prefs.subtitleAppearance).verticalPosition).toBe(2);
		expect(store.get(prefs.subtitleAppearance).textSize).toBe('large');
		expect(store.get(prefs.subtitleAppearance).subtitleStyling).toBe('Custom');
		expect(store.get(prefs.subtitleAppearance).aspectMode).toBe('cover');

		expect(storage.snapshot()).toEqual(before);
		expect(storage.writes).toBe(0);
		expect(storage.removals).toBe(0);
	});

	it('lit les préférences de l’utilisateur B, distinctes de A', () => {
		const storage = seededStorage();
		const store = createPrefsStore({ storage, userId: USER_B });

		expect(store.get(prefs.theme)).toBe('light');
		expect(store.get(prefs.dateTimeLocale)).toBe('en-US');
		expect(store.get(prefs.libraryPageSize)).toBe(0);
		expect(store.get(homeSectionPref(0))).toBe('latestmedia');
		expect(store.get(homeSectionPref(1))).toBe('nextup');
		expect(store.get(prefs.skipForwardLength)).toBe(10000);
		expect(store.get(prefs.subtitleAppearance).textSize).toBe('small');
	});

	it('lit les clés non préfixées quand aucun utilisateur n’est connu', () => {
		const storage = seededStorage();
		const store = createPrefsStore({ storage, userId: null });

		expect(store.get(prefs.theme)).toBe('dark');
		expect(store.get(prefs.layout)).toBe('desktop');
		expect(store.get(prefs.enableDts)).toBe(true);
		expect(store.get(prefs.maxVideoWidth)).toBe(1920);
		expect(store.get(prefs.subtitleBurnIn)).toBe('onlyimageformats');
		expect(store.get(prefs.subtitleRenderPgs)).toBe(true);
		expect(store.get(prefs.gamepad)).toBe(false);
		expect(store.get(prefs.chromecastBitrate)).toBe(8000000);
	});

	it('n’écrit que la clé demandée et préserve les autres utilisateurs', () => {
		const storage = seededStorage();
		const before = storage.snapshot();
		const store = createPrefsStore({ storage, userId: USER_A });

		store.set(prefs.themeSongs, false);

		const after = storage.snapshot();
		const changed = Object.keys(after).filter((key) => after[key] !== before[key]);

		expect(changed).toEqual([`${USER_A}-enableThemeSongs`]);
		expect(after[`${USER_A}-enableThemeSongs`]).toBe('false');
		expect(after[`${USER_B}-appTheme`]).toBe('light');
		expect(after[`${USER_B}-homesection0`]).toBe('latestmedia');
		expect(after.language).toBe('fr-FR');
		expect(after.appTheme).toBe('dark');
		expect(storage.removals).toBe(0);
	});

	it('préserve les clés inconnues de versions futures ou d’autres modules', () => {
		const storage = seededStorage();
		storage.setItem('sveltefin.inconnue', 'gardée');
		const before = storage.snapshot();
		const store = createPrefsStore({ storage, userId: USER_A });

		store.set(prefs.skipBackLength, 5000);

		expect(storage.getItem('sveltefin.inconnue')).toBe('gardée');
		expect(storage.getItem('appTheme')).toBe('dark');
		expect(storage.getItem('language')).toBe('fr-FR');

		const after = storage.snapshot();
		for (const key of Object.keys(before)) {
			if (key === `${USER_A}-skipBackLength`) continue;
			expect(after[key]).toBe(before[key]);
		}
	});

	it('ne saute pas les défauts quand une section vaut la chaîne vide', () => {
		const storage = seededStorage();
		const store = createPrefsStore({ storage, userId: USER_A });

		expect(storage.getItem(`${USER_A}-homesection2`)).toBe('');
		expect(store.get(homeSectionPref(2))).toBe('resumeaudio');
	});
});
