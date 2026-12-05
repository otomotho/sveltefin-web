/**
 * Extraits exacts d'un serveur Jellyfin 12.4 neuf (instance QA du 2026-12-05,
 * `GET /Localization/Cultures`, `/Devices`, `/Users/{id}` et
 * `/DisplayPreferences/usersettings` avec un jeton administrateur/utilisateur).
 *
 * Ces corps reproduisent les réponses qui cassaient les écrans contre un vrai
 * serveur alors que les fixtures « idéales » passaient :
 *
 * - `realCultures` : extrait des 10 entrées réellement renvoyées pour les codes
 *   dupliqués (`zho` ×5, `por` ×3, `spa` ×2) sur les 494 cultures du serveur ;
 * - `realDuplicateDevices` : deux sessions (`admin`, `user`) du **même**
 *   `DeviceId`, donc deux lignes de même `Id` dans `/Devices` ;
 * - `realUserConfiguration` / `realDisplayPreferences` : configuration d'un
 *   compte neuf, avec `CustomPrefs` contenant des valeurs `null`.
 *
 * Seuls les identifiants propres à l'instance (User Id, clé `Id` de l'appareil)
 * sont laissés tels quels : ils sont uniques par serveur et sans effet sur le
 * défaut observé.
 */
import type { CultureDto, DeviceInfoDto, DisplayPreferencesDto, UserDto } from '#lib/api/index.js';

/** Extrait exact des cultures dont le `ThreeLetterISOLanguageName` est dupliqué. */
export const realCultures: CultureDto[] = [
	{
		Name: 'Chinese',
		DisplayName: 'Chinese',
		TwoLetterISOLanguageName: 'zh',
		ThreeLetterISOLanguageName: 'zho',
		ThreeLetterISOLanguageNames: ['zho', 'chi']
	},
	{
		Name: 'Chinese (Bilingual)',
		DisplayName: 'Chinese (Bilingual)',
		TwoLetterISOLanguageName: 'ze',
		ThreeLetterISOLanguageName: 'zho',
		ThreeLetterISOLanguageNames: ['zho', 'chi']
	},
	{
		Name: 'zh-hk',
		DisplayName: 'Chinese (Hong Kong)',
		TwoLetterISOLanguageName: 'zh-hk',
		ThreeLetterISOLanguageName: 'zho',
		ThreeLetterISOLanguageNames: ['zho', 'chi']
	},
	{
		Name: 'zh-cn',
		DisplayName: 'Chinese (Simplified)',
		TwoLetterISOLanguageName: 'zh-cn',
		ThreeLetterISOLanguageName: 'zho',
		ThreeLetterISOLanguageNames: ['zho', 'chi']
	},
	{
		Name: 'zh-tw',
		DisplayName: 'Chinese (Traditional)',
		TwoLetterISOLanguageName: 'zh-tw',
		ThreeLetterISOLanguageName: 'zho',
		ThreeLetterISOLanguageNames: ['zho', 'chi']
	},
	{
		Name: 'Portuguese',
		DisplayName: 'Portuguese',
		TwoLetterISOLanguageName: 'pt',
		ThreeLetterISOLanguageName: 'por',
		ThreeLetterISOLanguageNames: ['por']
	},
	{
		Name: 'pt-br',
		DisplayName: 'Portuguese (Brazil)',
		TwoLetterISOLanguageName: 'pt-br',
		ThreeLetterISOLanguageName: 'por',
		ThreeLetterISOLanguageNames: ['por']
	},
	{
		Name: 'pt-pt',
		DisplayName: 'Portuguese (Portugal)',
		TwoLetterISOLanguageName: 'pt-pt',
		ThreeLetterISOLanguageName: 'por',
		ThreeLetterISOLanguageNames: ['por']
	},
	{
		Name: 'Spanish; Castilian',
		DisplayName: 'Spanish; Castilian',
		TwoLetterISOLanguageName: 'es',
		ThreeLetterISOLanguageName: 'spa',
		ThreeLetterISOLanguageNames: ['spa']
	},
	{
		Name: 'es-419',
		DisplayName: 'Spanish; Latin',
		TwoLetterISOLanguageName: 'es-419',
		ThreeLetterISOLanguageName: 'spa',
		ThreeLetterISOLanguageNames: ['spa']
	}
];

/** `Configuration` exacte d'un compte utilisateur neuf. */
export const realUserConfiguration = {
	PlayDefaultAudioTrack: true,
	SubtitleLanguagePreference: '',
	DisplayMissingEpisodes: false,
	GroupedFolders: [],
	SubtitleMode: 'Default' as const,
	DisplayCollectionsView: false,
	EnableLocalPassword: false,
	OrderedViews: [],
	LatestItemsExcludes: [],
	MyMediaExcludes: [],
	HidePlayedInLatest: true,
	RememberAudioSelections: true,
	RememberSubtitleSelections: true,
	EnableNextEpisodeAutoPlay: true,
	CastReceiverId: 'F007D354'
};

/** Compte utilisateur réel : configuration neuve + transcodage autorisé. */
export function realUser(id: string, name = 'user'): UserDto {
	return {
		Id: id,
		Name: name,
		Configuration: { ...realUserConfiguration },
		Policy: {
			IsAdministrator: false,
			EnableVideoPlaybackTranscoding: true,
			EnableAudioPlaybackTranscoding: true,
			AuthenticationProviderId: 'Default',
			PasswordResetProviderId: 'Default'
		}
	};
}

/** `GET /DisplayPreferences/usersettings` exact (avec des `CustomPrefs` à `null`). */
export const realDisplayPreferences: DisplayPreferencesDto = {
	Id: '3ce5b65d-e116-d731-65d1-efc4a30ec35c',
	SortBy: 'SortName',
	RememberIndexing: false,
	PrimaryImageHeight: 250,
	PrimaryImageWidth: 250,
	CustomPrefs: {
		chromecastVersion: 'stable',
		skipForwardLength: '30000',
		skipBackLength: '10000',
		enableNextVideoInfoOverlay: 'False',
		tvhome: null,
		dashboardTheme: null
	},
	ScrollDirection: 'Horizontal',
	ShowBackdrop: true,
	RememberSorting: false,
	SortOrder: 'Ascending',
	ShowSidebar: false,
	Client: 'emby'
};

/** `GET /System/Info` : récepteurs Cast du serveur. */
export const realCastReceivers = [
	{ Id: 'F007D354', Name: 'Stable' },
	{ Id: '6F511C87', Name: 'Unstable' }
];

/**
 * Deux lignes de `/Devices` de **même `Id`** (`parity-probe`) : le même client
 * connecté successivement en administrateur puis en utilisateur. C'est la
 * réponse réelle du serveur jetable, et le cas qui déclenchait
 * `each_key_duplicate` sur la table des appareils.
 */
export function realDuplicateDevices(adminId: string, userId: string): DeviceInfoDto[] {
	const capabilities = {
		PlayableMediaTypes: [],
		SupportedCommands: [],
		SupportsMediaControl: false,
		SupportsPersistentIdentifier: true
	};

	return [
		{
			Name: 'Web Browser',
			Id: 'parity-probe',
			LastUserName: 'admin',
			AppName: 'sveltefin-web',
			AppVersion: '0.0.0',
			LastUserId: adminId,
			DateLastActivity: '2026-12-05T01:43:25.7626914Z',
			Capabilities: capabilities
		},
		{
			Name: 'Web Browser',
			Id: 'parity-probe',
			LastUserName: 'user',
			AppName: 'sveltefin-web',
			AppVersion: '0.0.0',
			LastUserId: userId,
			DateLastActivity: '2026-12-05T01:43:12.4528895Z',
			Capabilities: capabilities
		}
	];
}
