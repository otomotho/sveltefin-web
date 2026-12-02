/**
 * Préférences utilisateur et applicatives, aux clés exactes de `jellyfin-web`.
 *
 * Point d'entrée unique du module :
 *
 * ```ts
 * const store = createPrefsStore({ userId });
 * store.get(prefs.themeSongs);
 * store.set(prefs.skipForwardLength, 45_000);
 * store.subscribe(({ pref, value, previous }) => { … });
 * ```
 *
 * Les écrans (#46) consomment ces poignées typées ; ils n'écrivent jamais de
 * clé `localStorage` à la main. La langue reste gérée par `$lib/i18n` (#15,
 * `LOCALE_STORAGE_KEY = 'language'`) et le thème par `$lib/theme` : ce module
 * réutilise leurs clés/validateurs sans dupliquer leur logique.
 */

export {
	DEFAULT_HOME_SECTIONS,
	DEFAULT_SUBTITLE_APPEARANCE,
	DISPLAY_PREFERENCES_CLIENT_ID,
	DISPLAY_PREFERENCES_ID,
	HOME_SECTION_TYPES,
	LAYOUT_MODES,
	MEDIA_SEGMENT_TYPES,
	SEGMENT_ACTIONS,
	SUBTITLE_APPEARANCE_KEY,
	SUBTITLE_ASPECT_MODES,
	SUBTITLE_DROP_SHADOWS,
	SUBTITLE_FONTS,
	SUBTITLE_MODES,
	SUBTITLE_STYLING,
	SUBTITLE_TEXT_SIZES,
	SUBTITLE_TEXT_WEIGHTS,
	automaticBitratePref,
	homeSectionPref,
	landingPref,
	libraryViewPref,
	prefs,
	resolveCustomPref,
	resolveUserConfigPref,
	segmentActionPref,
	storageKeyFor,
	streamingBitratePref,
	toBoolean,
	type BitrateMediaType,
	type HomeSectionType,
	type LibraryViewSettings,
	type MediaSegmentType,
	type PrefDefinition,
	type PrefScope,
	type PrefTarget,
	type Prefs,
	type SegmentAction,
	type SubtitleAppearance
} from './keys.js';

export {
	PrefsStore,
	createPrefsStore,
	type CreatePrefsStoreOptions,
	type PrefChangeEvent
} from './store.svelte.js';

export type { PrefsSyncAdapter, PrefsSyncEntry } from './sync.js';
