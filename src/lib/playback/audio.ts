/**
 * Lecture audio : `jellyfin-web@6d967b1` n'appelle pas `PlaybackInfo` pour un
 * item audio serveur. Il construit `/Audio/{id}/universal` à partir du premier
 * profil de transcode audio et de tous les conteneurs direct play déclarés ;
 * le serveur choisit ensuite direct play ou transcode (redirection).
 *
 * Cette reproduction garde exactement la même URL et les mêmes paramètres.
 */
import type { PlaybackDeviceProfile, PlaybackTranscodingProfile } from './device-profile.js';
import {
	PlaybackNegotiationError,
	appendQuery,
	resolveUrl,
	type PlaybackDecision
} from './decision.js';

export interface AudioStreamUrlOptions {
	readonly itemId: string;
	readonly userId: string;
	readonly deviceId: string;
	readonly accessToken?: string;
	readonly baseUrl: string;
	readonly maxStreamingBitrate: number;
	readonly startTimeTicks?: number;
	readonly playSessionId?: number;
	readonly supportsRemoteAudio?: boolean;
}

interface AudioMaxValues {
	readonly maxAudioSampleRate?: string;
	readonly maxAudioBitDepth?: string;
	readonly maxAudioBitrate?: string;
}

function getAudioMaxValues(profile: PlaybackDeviceProfile): AudioMaxValues {
	let maxAudioSampleRate: string | undefined;
	let maxAudioBitDepth: string | undefined;
	let maxAudioBitrate: string | undefined;

	for (const codecProfile of profile.CodecProfiles ?? []) {
		if (codecProfile.Type !== 'Audio') continue;

		for (const condition of codecProfile.Conditions ?? []) {
			if (condition.Condition !== 'LessThanEqual') continue;
			if (condition.Property === 'AudioBitDepth') maxAudioBitDepth = condition.Value;
			else if (condition.Property === 'AudioSampleRate') maxAudioSampleRate = condition.Value;
			else if (condition.Property === 'AudioBitrate') maxAudioBitrate = condition.Value;
		}
	}

	return { maxAudioSampleRate, maxAudioBitDepth, maxAudioBitrate };
}

function directPlayContainers(profile: PlaybackDeviceProfile): string {
	const containers: string[] = [];

	for (const entry of profile.DirectPlayProfiles ?? []) {
		if (entry.Type !== 'Audio' || !entry.Container) continue;
		containers.push(entry.AudioCodec ? `${entry.Container}|${entry.AudioCodec}` : entry.Container);
	}

	return containers.join(',');
}

function firstStreamingAudioProfile(profile: PlaybackDeviceProfile): PlaybackTranscodingProfile {
	const entry = (profile.TranscodingProfiles ?? []).find(
		(candidate) => candidate.Type === 'Audio' && candidate.Context === 'Streaming'
	);

	if (!entry) {
		throw new PlaybackNegotiationError('no-media-source');
	}

	return entry;
}

/**
 * Construit l'URL `Audio/{id}/universal` de la référence.
 */
export function buildAudioStreamUrl(
	profile: PlaybackDeviceProfile,
	options: AudioStreamUrlOptions
): string {
	const transcoding = firstStreamingAudioProfile(profile);
	const maxValues = getAudioMaxValues(profile);

	return resolveUrl(
		options.baseUrl,
		appendQuery(`Audio/${options.itemId}/universal`, {
			UserId: options.userId,
			DeviceId: options.deviceId,
			MaxStreamingBitrate: maxValues.maxAudioBitrate || options.maxStreamingBitrate,
			Container: directPlayContainers(profile),
			TranscodingContainer: transcoding.Container,
			TranscodingProtocol: transcoding.Protocol,
			AudioCodec: transcoding.AudioCodec,
			MaxAudioSampleRate: maxValues.maxAudioSampleRate,
			MaxAudioBitDepth: maxValues.maxAudioBitDepth,
			ApiKey: options.accessToken,
			PlaySessionId: options.playSessionId ?? Date.now(),
			StartTimeTicks: options.startTimeTicks ?? 0,
			EnableRedirection: true,
			EnableRemoteMedia: options.supportsRemoteAudio ?? true,
			EnableAudioVbrEncoding: transcoding.EnableAudioVbrEncoding
		})
	);
}

export function buildAudioDecision(
	profile: PlaybackDeviceProfile,
	options: AudioStreamUrlOptions
): PlaybackDecision {
	const sessionId = options.playSessionId ?? Date.now();
	const url = buildAudioStreamUrl(profile, { ...options, playSessionId: sessionId });

	return {
		mode: 'transcode',
		url,
		reasons: [],
		mediaSourceId: options.itemId,
		audioIndex: null,
		subtitleIndex: null,
		mediaSource: { Id: options.itemId, MediaStreams: [] },
		playSessionId: String(sessionId)
	};
}
