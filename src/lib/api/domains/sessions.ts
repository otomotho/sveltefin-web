/**
 * Domaine « sessions » : groupes SyncPlay (création, adhésion, commandes de
 * lecture) et abonnement WebSocket aux messages du serveur.
 */
import type {
	GroupInfoDto,
	GroupUpdate,
	ReadyRequestDto,
	SendCommand
} from '@jellyfin/sdk/lib/generated-client/models';
import { getSyncPlayApi } from '@jellyfin/sdk/lib/utils/api/index.js';
import { OutboundWebSocketMessageType } from '@jellyfin/sdk/lib/websocket/index.js';
import type { ApiContext, ApiRequestOptions } from '../types.js';
import { encodeSegment } from '../types.js';

/**
 * Messages SyncPlay poussés par le serveur (WebSocket `/socket`).
 * Les noms viennent du SDK : `SyncPlayCommand` et `SyncPlayGroupUpdate`
 * (`src/scripts/serverNotifications.js:198-203` de la référence).
 */
export interface SyncPlaySocketHandlers {
	readonly onCommand?: (command: SendCommand) => void;
	readonly onGroupUpdate?: (update: GroupUpdate) => void;
}

export interface SessionsDomain {
	/** `GET /SyncPlay/List` — groupes disponibles. */
	getSyncPlayGroups(options?: ApiRequestOptions): Promise<GroupInfoDto[]>;
	/** `GET /SyncPlay/{id}` — état d'un groupe. */
	getSyncPlayGroup(groupId: string, options?: ApiRequestOptions): Promise<GroupInfoDto>;
	/** `POST /SyncPlay/New` — crée un groupe (`{ GroupName }`). */
	createSyncPlayGroup(groupName: string, options?: ApiRequestOptions): Promise<GroupInfoDto>;
	/** `POST /SyncPlay/Join` — rejoint un groupe (`{ GroupId }`). */
	joinSyncPlayGroup(groupId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Leave` — quitte le groupe courant. */
	leaveSyncPlayGroup(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Ping` — rapporte le demi-RTT mesuré (`{ Ping }`). */
	syncPlayPing(ping: number, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Ready` — état du lecteur prêt à suivre le groupe. */
	syncPlayReady(status: ReadyRequestDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Pause` — demande la pause du groupe. */
	syncPlayPause(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Unpause` — demande la reprise du groupe. */
	syncPlayUnpause(options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Seek` — demande un seek du groupe (`{ PositionTicks }`). */
	syncPlaySeek(positionTicks: number, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/NextItem` — demande l'item suivant (`{ PlaylistItemId }`). */
	syncPlayNextItem(playlistItemId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/Stop` — demande l'arrêt du groupe. */
	syncPlayStop(options?: ApiRequestOptions): Promise<void>;
	/**
	 * Abonnement WebSocket aux commandes et mises à jour de groupe SyncPlay.
	 * Le SDK restaure l'abonnement après une reconnexion.
	 */
	subscribeSyncPlay(handlers: SyncPlaySocketHandlers): () => void;
}

export function createSessionsDomain({ api, run }: ApiContext): SessionsDomain {
	return {
		getSyncPlayGroups(requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/SyncPlay/List',
					send: (signal) => getSyncPlayApi(api).syncPlayGetGroups({ signal })
				},
				requestOptions
			);
		},

		getSyncPlayGroup(groupId, requestOptions) {
			return run(
				{
					method: 'GET',
					path: `/SyncPlay/${encodeSegment(groupId)}`,
					send: (signal) => getSyncPlayApi(api).syncPlayGetGroup({ id: groupId }, { signal })
				},
				requestOptions
			);
		},

		createSyncPlayGroup(groupName, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/New',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayCreateGroup(
							{ newGroupRequestDto: { GroupName: groupName } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		joinSyncPlayGroup(groupId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Join',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayJoinGroup(
							{ joinGroupRequestDto: { GroupId: groupId } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		leaveSyncPlayGroup(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Leave',
					send: (signal) => getSyncPlayApi(api).syncPlayLeaveGroup({ signal })
				},
				requestOptions
			);
		},

		syncPlayPing(ping, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Ping',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayPing({ pingRequestDto: { Ping: ping } }, { signal })
				},
				requestOptions
			);
		},

		syncPlayReady(status, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Ready',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayReady({ readyRequestDto: status }, { signal })
				},
				requestOptions
			);
		},

		syncPlayPause(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Pause',
					send: (signal) => getSyncPlayApi(api).syncPlayPause({ signal })
				},
				requestOptions
			);
		},

		syncPlayUnpause(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Unpause',
					send: (signal) => getSyncPlayApi(api).syncPlayUnpause({ signal })
				},
				requestOptions
			);
		},

		syncPlaySeek(positionTicks, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Seek',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySeek(
							{ seekRequestDto: { PositionTicks: positionTicks } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayNextItem(playlistItemId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/NextItem',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayNextItem(
							{ nextItemRequestDto: { PlaylistItemId: playlistItemId } },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayStop(requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Stop',
					send: (signal) => getSyncPlayApi(api).syncPlayStop({ signal })
				},
				requestOptions
			);
		},

		subscribeSyncPlay(handlers) {
			return api.subscribe(
				[
					OutboundWebSocketMessageType.SyncPlayCommand,
					OutboundWebSocketMessageType.SyncPlayGroupUpdate
				],
				(message) => {
					if (message.MessageType === OutboundWebSocketMessageType.SyncPlayCommand) {
						handlers.onCommand?.(message.Data as SendCommand);
					} else if (
						message.MessageType === OutboundWebSocketMessageType.SyncPlayGroupUpdate
					) {
						handlers.onGroupUpdate?.(message.Data as GroupUpdate);
					}
				}
			);
		}
	};
}

export type { GroupInfoDto, GroupUpdate, ReadyRequestDto, SendCommand };
