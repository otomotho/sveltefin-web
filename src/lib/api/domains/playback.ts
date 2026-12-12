/**
 * Domaine « lecture » : négociation des flux, mesure de débit et rapports de
 * lecture (`/Sessions/Playing*`).
 */
import type {
	LyricDto,
	PlaybackInfoDto,
	PlaybackInfoResponse,
	PlaybackProgressInfo,
	PlaybackStartInfo,
	PlaybackStopInfo
} from '@jellyfin/sdk/lib/generated-client/models';
import type { MediaInfoApiGetPlaybackInfoRequest } from '@jellyfin/sdk/lib/generated-client/api/media-info-api';
import type { AxiosResponse } from 'axios';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

import { lazyImport } from '../lazy-sdk.js';

const lyricApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/lyric-api.js'));
const mediaInfoApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/media-info-api.js'));
const sessionApiSdk = lazyImport(() => import('@jellyfin/sdk/lib/utils/api/session-api.js'));

/**
 * `PlaybackProgressInfo` du SDK 1.0.2 ne déclare pas `EventName`, alors que le
 * serveur l'accepte (`pause`, `unpause`, `seek`, `timeupdate`). Additif local.
 */
export interface PlaybackProgressReport extends PlaybackProgressInfo {
	readonly EventName?: string;
}

export interface PlaybackDomain {
	/**
	 * `POST /Items/{id}/PlaybackInfo` — même contrat que `getPlaybackInfo` de la
	 * référence (`jellyfin-apiclient@1.11.0`), qui poste le `DeviceProfile` : le
	 * GET `/Items/{id}/PlaybackInfo` du SDK n'est pas appelé par la release.
	 * `params` sert de `PlaybackInfoDto` (query et corps).
	 */
	getPlaybackInfo(
		itemId: string,
		params?: Omit<MediaInfoApiGetPlaybackInfoRequest, 'itemId'>,
		options?: ApiRequestOptions
	): Promise<PlaybackInfoResponse>;
	/**
	 * `POST /Items/{id}/PlaybackInfo` — négociation de lecture avec `DeviceProfile`
	 * dans le corps, comme `jellyfin-web@6d967b1` (`getPostedPlaybackInfo`).
	 */
	getPostedPlaybackInfo(
		itemId: string,
		playbackInfo: PlaybackInfoDto,
		options?: ApiRequestOptions
	): Promise<PlaybackInfoResponse>;
	/**
	 * `GET /Playback/BitrateTest?size=…` — octets de mesure du débit réseau,
	 * utilisés par la détection de bande passante de la référence.
	 */
	getBitrateTestBytes(size: number, options?: ApiRequestOptions): Promise<ArrayBuffer>;
	/**
	 * `GET /Audio/{id}/Lyrics` — paroles d'une piste. `Start` est exprimé en
	 * ticks (10 000 000 par seconde) ; un `Start` absent ou `null` signifie des
	 * paroles non synchronisées, comme `jellyfin-web@6d967b1`
	 * (`controllers/lyrics.js`).
	 */
	getLyrics(itemId: string, options?: ApiRequestOptions): Promise<LyricDto>;
	/**
	 * `POST /Sessions/Playing` — démarrage de lecture (#36).
	 * La position et les métadonnées voyagent dans le corps, jamais dans la
	 * query : la trace ne peut donc pas les exposer.
	 */
	reportPlaybackStart(info: PlaybackStartInfo, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Sessions/Playing/Progress` — progression et changements d'état. */
	reportPlaybackProgress(info: PlaybackProgressReport, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `POST /Sessions/Playing/Stopped` — arrêt avec `PositionTicks`.
	 * C'est le serveur qui en déduit la reprise et le statut « vu ».
	 */
	reportPlaybackStopped(info: PlaybackStopInfo, options?: ApiRequestOptions): Promise<void>;
	/**
	 * `DELETE /Videos/ActiveEncodings?playSessionId=…` — arrête un encodage
	 * actif. Le SDK 1.0.2 n'expose pas cet endpoint : on passe par son
	 * `axiosInstance`, donc par le même `run()` (trace, timeout, abort).
	 */
	stopActiveEncodings(playSessionId: string, options?: ApiRequestOptions): Promise<void>;
}

export function createPlaybackDomain({ api, run }: ApiContext): PlaybackDomain {
	return {
		getPlaybackInfo(itemId, params = {}, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/PlaybackInfo`,
					query: params,
					// La référence poste `Items/{itemId}/PlaybackInfo` avec le
					// `DeviceProfile` dans le corps : c'est `getPostedPlaybackInfo` du
					// SDK, pas le GET du même chemin.
					send: async (signal) =>
						(await mediaInfoApiSdk())
							.getMediaInfoApi(api)
							.getPostedPlaybackInfo(
								{ itemId, playbackInfoDto: params as unknown as PlaybackInfoDto },
								{ signal }
							)
				},
				requestOptions
			);
		},

		getPostedPlaybackInfo(itemId, playbackInfo, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Items/${encodeSegment(itemId)}/PlaybackInfo`,
					query: playbackInfo,
					send: async (signal) =>
						(await mediaInfoApiSdk())
							.getMediaInfoApi(api)
							.getPostedPlaybackInfo({ itemId, playbackInfoDto: playbackInfo }, { signal })
				},
				requestOptions
			);
		},

		getBitrateTestBytes(size, requestOptions) {
			return run<ArrayBuffer>(
				{
					method: 'GET',
					path: '/Playback/BitrateTest',
					query: { size },
					send: async (signal) =>
						(await mediaInfoApiSdk()).getMediaInfoApi(api).getBitrateTestBytes(
							{ size },
							{
								signal,
								responseType: 'arraybuffer'
							}
						) as unknown as Promise<AxiosResponse<ArrayBuffer>>
				},
				requestOptions
			);
		},

		getLyrics(itemId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/Audio/${encodeSegment(itemId)}/Lyrics`,
					send: async (signal) =>
						(await lyricApiSdk()).getLyricApi(api).getLyrics({ itemId }, { signal })
				},
				requestOptions
			);
		},

		reportPlaybackStart(info, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Playing',
					send: async (signal) =>
						(await sessionApiSdk())
							.getSessionApi(api)
							.reportPlaybackStart({ playbackStartInfo: info }, { signal })
				},
				requestOptions
			);
		},

		reportPlaybackProgress(info, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Playing/Progress',
					send: async (signal) =>
						(await sessionApiSdk())
							.getSessionApi(api)
							.reportPlaybackProgress({ playbackProgressInfo: info }, { signal })
				},
				requestOptions
			);
		},

		reportPlaybackStopped(info, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Playing/Stopped',
					send: async (signal) =>
						(await sessionApiSdk())
							.getSessionApi(api)
							.reportPlaybackStopped({ playbackStopInfo: info }, { signal })
				},
				requestOptions
			);
		},

		stopActiveEncodings(playSessionId, requestOptions) {
			// Le serveur exige `deviceId` (validation [FromQuery] obligatoire, 400
			// sinon) : la référence envoie `{ deviceId, PlaySessionId }`
			// (`jellyfin-apiclient@1.11.0`, apiclient.js). Sans lui l'endpoint
			// répond toujours 400, même avec un encodage actif.
			const deviceId = api.deviceInfo.id;
			return run(
				{
					method: 'DELETE',
					path: '/Videos/ActiveEncodings',
					query: { deviceId, playSessionId },
					send: (signal) =>
						api.axiosInstance.delete(`${api.basePath}/Videos/ActiveEncodings`, {
							params: { deviceId, playSessionId },
							headers: { Authorization: api.authorizationHeader },
							signal
						}) as unknown as Promise<AxiosResponse<void>>
				},
				requestOptions
			);
		}
	};
}

export type {
	LyricDto,
	PlaybackInfoDto,
	PlaybackInfoResponse,
	PlaybackProgressInfo,
	PlaybackStartInfo,
	PlaybackStopInfo
};
export type { MediaInfoApiGetPlaybackInfoRequest } from '@jellyfin/sdk/lib/generated-client/api/media-info-api';
