/**
 * Factories typées pour les tests : chaque objet est un `BaseItemDto`/`UserDto`/…
 * valide du SDK Jellyfin, complété par des valeurs déterministes. Les overrides
 * sont `DeepPartial` : un objet imbriqué est fusionné, un tableau est remplacé.
 *
 * Les identifiants par défaut sont stables pour que les assertions restent
 * déterministes ; passe `Id`, `Name`, … pour distinguer plusieurs objets.
 */
import type {
	BaseItemDto,
	MediaSourceInfo,
	MediaStream,
	PlaybackInfoResponse,
	UserDto
} from '@jellyfin/sdk/lib/generated-client/models';

/** Rend toutes les propriétés d'un type optionnelles, récursivement. */
export type DeepPartial<T> = T extends (infer U)[]
	? DeepPartial<U>[]
	: T extends object
		? { [K in keyof T]?: DeepPartial<T[K]> }
		: T;

type AnyRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is AnyRecord {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Fusionne `override` dans `base` (muté). Les objets plats sont fusionnés
 * récursivement ; les tableaux et les scalaires remplacent la valeur de base.
 */
function merge<T>(base: T, override?: DeepPartial<T>): T {
	if (override !== undefined) {
		mergeInto(base as AnyRecord, override as AnyRecord);
	}
	return base;
}

function mergeInto(target: AnyRecord, override: AnyRecord): void {
	for (const [key, value] of Object.entries(override)) {
		const current = target[key];
		if (isPlainObject(current) && isPlainObject(value)) {
			mergeInto(current, value);
		} else if (value !== undefined) {
			target[key] = value;
		}
	}
}

const DEFAULT_USER_DATA = {
	PlaybackPositionTicks: 0,
	PlayCount: 0,
	IsFavorite: false,
	Played: false,
	Key: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708'
} as const;

/** `BaseItemDto` minimal : un film 4K HEVC, cohérent avec la médiathèque de test. */
export function makeItem(overrides: DeepPartial<BaseItemDto> = {}): BaseItemDto {
	const base: BaseItemDto = {
		Name: 'Fixture Movie',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		Id: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708',
		DateCreated: '2024-01-01T00:00:00.0000000Z',
		Container: 'mkv',
		SortName: 'fixture movie',
		PremiereDate: '2024-01-01T00:00:00.0000000Z',
		RunTimeTicks: 72000000000,
		ProductionYear: 2024,
		IsFolder: false,
		Type: 'Movie',
		MediaType: 'Video',
		UserData: { ...DEFAULT_USER_DATA },
		ImageTags: { Primary: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' },
		BackdropImageTags: []
	};

	return merge(base, overrides);
}

/** `BaseItemDto` d'une bibliothèque (`CollectionFolder`), p. ex. « Films ». */
export function makeLibrary(overrides: DeepPartial<BaseItemDto> = {}): BaseItemDto {
	const base: BaseItemDto = {
		Name: 'Films',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		Id: '11111111111111111111111111111111',
		Type: 'CollectionFolder',
		CollectionType: 'movies',
		IsFolder: true,
		UserData: { ...DEFAULT_USER_DATA, Key: '11111111111111111111111111111111' },
		ImageTags: {},
		BackdropImageTags: []
	};

	return merge(base, overrides);
}

/** `UserDto` d'un utilisateur Jellyfin standard. */
export function makeUser(overrides: DeepPartial<UserDto> = {}): UserDto {
	const base: UserDto = {
		Name: 'thomas',
		ServerId: '9c8f0e0a1b2c4d3e8f7a6b5c4d3e2f10',
		ServerName: 'guinness',
		Id: 'd0c5f3e7a1b24c6d8e0f2a4b6c8d0e1f',
		HasPassword: true,
		HasConfiguredPassword: true,
		HasConfiguredEasyPassword: false,
		EnableAutoLogin: false,
		Configuration: {
			PlayDefaultAudioTrack: true,
			SubtitleLanguagePreference: 'fre',
			DisplayMissingEpisodes: false,
			SubtitleMode: 'Smart',
			HidePlayedInLatest: true,
			RememberAudioSelections: true,
			RememberSubtitleSelections: true,
			EnableNextEpisodeAutoPlay: true
		},
		Policy: {
			IsAdministrator: false,
			IsHidden: false,
			IsDisabled: false,
			EnableRemoteAccess: true,
			EnableMediaPlayback: true,
			EnableAudioPlaybackTranscoding: true,
			EnableVideoPlaybackTranscoding: true,
			EnablePlaybackRemuxing: true,
			EnableContentDownloading: true,
			EnableAllDevices: true,
			EnableAllChannels: true,
			EnableAllFolders: true,
			AuthenticationProviderId:
				'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider',
			PasswordResetProviderId: 'Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider'
		},
		PrimaryImageAspectRatio: 1
	};

	return merge(base, overrides);
}

function makeStream(overrides: DeepPartial<MediaStream> = {}): MediaStream {
	const base: MediaStream = {
		Codec: 'hevc',
		Language: 'und',
		TimeBase: '1/1000',
		VideoRange: 'HDR',
		VideoRangeType: 'HDR10',
		DisplayTitle: '4K HEVC HDR',
		IsInterlaced: false,
		BitRate: 48584837,
		BitDepth: 10,
		IsDefault: true,
		IsForced: false,
		Height: 2160,
		Width: 3840,
		Profile: 'Main 10',
		Type: 'Video',
		Index: 0,
		IsExternal: false,
		PixelFormat: 'yuv420p10le'
	};

	return merge(base, overrides);
}

function makeMediaSource(overrides: DeepPartial<MediaSourceInfo> = {}): MediaSourceInfo {
	const base: MediaSourceInfo = {
		Protocol: 'File',
		Id: '3f2b1a4c5d6e7f8091a2b3c4d5e6f708',
		Path: '/media/films/Fixture Movie/Fixture Movie.mkv',
		Type: 'Default',
		Container: 'mkv',
		Size: 58274119680,
		Name: 'Fixture Movie - 2160p HEVC',
		IsRemote: false,
		RunTimeTicks: 99600000000,
		SupportsTranscoding: true,
		SupportsDirectStream: true,
		SupportsDirectPlay: true,
		IsInfiniteStream: false,
		VideoType: 'BluRay',
		MediaStreams: [
			makeStream(),
			makeStream({ Codec: 'eac3', Type: 'Audio', Index: 1, Profile: 'Dolby Digital Plus' })
		],
		MediaAttachments: [],
		Formats: [],
		Bitrate: 49224837,
		RequiredHttpHeaders: {},
		DefaultAudioStreamIndex: 1
	};

	return merge(base, overrides);
}

/** `PlaybackInfoResponse` avec une source 4K HEVC et une piste audio. */
export function makePlaybackInfo(
	overrides: DeepPartial<PlaybackInfoResponse> = {}
): PlaybackInfoResponse {
	const base: PlaybackInfoResponse = {
		MediaSources: [makeMediaSource()],
		PlaySessionId: 'f1e2d3c4b5a69788796a5b4c3d2e1f00'
	};

	return merge(base, overrides);
}
