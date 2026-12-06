/**
 * Domaine « sessions » : sessions actives (accueil admin, issue 155), groupes
 * SyncPlay (création, adhésion, commandes de lecture) et abonnement WebSocket
 * aux messages du serveur.
 */
import type {
	BufferRequestDto,
	ClientCapabilitiesDto,
	GeneralCommand,
	GroupInfoDto,
	GroupUpdate,
	IgnoreWaitRequestDto,
	MessageCommand,
	MovePlaylistItemRequestDto,
	PlayRequestDto,
	PreviousItemRequestDto,
	QueueRequestDto,
	ReadyRequestDto,
	RemoveFromPlaylistRequestDto,
	SendCommand,
	SessionInfoDto,
	SetPlaylistItemRequestDto,
	SetRepeatModeRequestDto,
	SetShuffleModeRequestDto,
	PlaystateRequest
} from '@jellyfin/sdk/lib/generated-client/models';
import { PlayCommand, PlaystateCommand } from '@jellyfin/sdk/lib/generated-client/models';
import type { SessionApiGetSessionsRequest } from '@jellyfin/sdk/lib/generated-client/api/session-api';
import { getSessionApi, getSyncPlayApi } from '@jellyfin/sdk/lib/utils/api/index.js';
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

/**
 * Commandes de télécommande poussées par le serveur sur le socket de **cette**
 * session (`GeneralCommand` et `Playstate`). Le serveur envoie chaque commande
 * sur la connexion de la session visée ; le `DeviceId` éventuellement présent
 * dans `Data` permet à l'appelant de refuser une commande destinée à un autre
 * appareil.
 */
export interface SessionCommandHandlers {
	readonly onGeneralCommand?: (command: GeneralCommand) => void;
	readonly onPlaystate?: (request: PlaystateRequest) => void;
}

export interface SessionsDomain {
	/**
	 * `GET /Sessions` — sessions actives du serveur (issue 155).
	 * La référence (`useLiveSessions`) demande `activeWithinSeconds: 960`
	 * puis filtre les 95 dernières secondes côté client.
	 */
	getSessions(
		params?: SessionApiGetSessionsRequest,
		options?: ApiRequestOptions
	): Promise<SessionInfoDto[]>;
	/**
	 * `POST /Sessions/{id}/Message` — affiche un message sur le client distant
	 * (`DeviceCard` de la référence, `TimeoutMs: 5000`).
	 */
	sendSessionMessage(
		sessionId: string,
		message: MessageCommand,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Sessions/{id}/Playing/Stop` — arrête la lecture de la session. */
	stopSession(sessionId: string, options?: ApiRequestOptions): Promise<void>;
	/** `POST /Sessions/Capabilities/Full` — déclare les capacités du client. */
	reportCapabilities(
		capabilities: ClientCapabilitiesDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Sessions/{id}/Command` — commande générale vers un client distant. */
	sendCommand(
		sessionId: string,
		command: GeneralCommand,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Sessions/{id}/Playing` — lance la lecture d'items sur un client distant. */
	sendPlayCommand(
		sessionId: string,
		command: PlayCommand,
		itemIds: readonly string[],
		params?: {
			readonly startPositionTicks?: number;
			readonly mediaSourceId?: string;
			readonly audioStreamIndex?: number;
			readonly subtitleStreamIndex?: number;
			readonly startIndex?: number;
		},
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /Sessions/{id}/Playing/{command}` — pause, stop, seek… d'un client distant. */
	sendPlayStateCommand(
		sessionId: string,
		command: PlaystateCommand,
		params?: { readonly seekPositionTicks?: number; readonly controllingUserId?: string },
		options?: ApiRequestOptions
	): Promise<void>;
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
	/** `POST /SyncPlay/Buffering` — signale l'état de mise en tampon du lecteur. */
	syncPlayBuffering(status: BufferRequestDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/MovePlaylistItem` — déplace un item de la playlist du groupe. */
	syncPlayMovePlaylistItem(
		request: MovePlaylistItemRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/PreviousItem` — demande l'item précédent. */
	syncPlayPreviousItem(
		request: PreviousItemRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/Queue` — ajoute des items à la file du groupe. */
	syncPlayQueue(request: QueueRequestDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/RemoveFromPlaylist` — retire des items de la playlist du groupe. */
	syncPlayRemoveFromPlaylist(
		request: RemoveFromPlaylistRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/SetIgnoreWait` — ignore temporairement l'attente du groupe. */
	syncPlaySetIgnoreWait(
		request: IgnoreWaitRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/SetNewQueue` — remplace la file du groupe. */
	syncPlaySetNewQueue(request: PlayRequestDto, options?: ApiRequestOptions): Promise<void>;
	/** `POST /SyncPlay/SetPlaylistItem` — sélectionne un item de la playlist. */
	syncPlaySetPlaylistItem(
		request: SetPlaylistItemRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/SetRepeatMode` — règle la répétition du groupe. */
	syncPlaySetRepeatMode(
		request: SetRepeatModeRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/** `POST /SyncPlay/SetShuffleMode` — règle la lecture aléatoire du groupe. */
	syncPlaySetShuffleMode(
		request: SetShuffleModeRequestDto,
		options?: ApiRequestOptions
	): Promise<void>;
	/**
	 * Abonnement WebSocket aux commandes et mises à jour de groupe SyncPlay.
	 * Le SDK restaure l'abonnement après une reconnexion.
	 */
	subscribeSyncPlay(handlers: SyncPlaySocketHandlers): () => void;
	/**
	 * Abonnement WebSocket aux commandes de télécommande adressées à cette
	 * session (`GeneralCommand`, `Playstate`). Le canal est libéré par la
	 * fonction retournée ; le SDK le rétablit après une reconnexion.
	 */
	subscribeSessionCommands(handlers: SessionCommandHandlers): () => void;
}

export function createSessionsDomain({ api, run }: ApiContext): SessionsDomain {
	return {
		getSessions(params = {}, requestOptions) {
			return run(
				{
					method: 'GET',
					path: '/Sessions',
					query: params,
					send: (signal) => getSessionApi(api).getSessions(params, { signal })
				},
				requestOptions
			);
		},

		sendSessionMessage(sessionId, message, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Sessions/${encodeSegment(sessionId)}/Message`,
					send: (signal) =>
						getSessionApi(api).sendMessageCommand(
							{ sessionId, messageCommand: message },
							{ signal }
						)
				},
				requestOptions
			);
		},

		stopSession(sessionId, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Sessions/${encodeSegment(sessionId)}/Playing/Stop`,
					send: (signal) =>
						getSessionApi(api).sendPlaystateCommand(
							{ sessionId, command: PlaystateCommand.Stop },
							{ signal }
						)
				},
				requestOptions
			);
		},

		reportCapabilities(capabilities, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/Sessions/Capabilities/Full',
					send: (signal) =>
						getSessionApi(api).postFullCapabilities(
							{ clientCapabilitiesDto: capabilities },
							{ signal }
						)
				},
				requestOptions
			);
		},

		sendCommand(sessionId, command, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Sessions/${encodeSegment(sessionId)}/Command`,
					send: (signal) =>
						getSessionApi(api).sendFullGeneralCommand(
							{ sessionId, generalCommand: command },
							{ signal }
						)
				},
				requestOptions
			);
		},

		sendPlayCommand(sessionId, command, itemIds, params = {}, requestOptions) {
			const query = {
				playCommand: command,
				itemIds: [...itemIds],
				...params
			};

			return run(
				{
					method: 'POST',
					path: `/Sessions/${encodeSegment(sessionId)}/Playing`,
					query,
					send: (signal) =>
						getSessionApi(api).play({ sessionId, playCommand: command, itemIds: [...itemIds], ...params }, { signal })
				},
				requestOptions
			);
		},

		sendPlayStateCommand(sessionId, command, params = {}, requestOptions) {
			return run(
				{
					method: 'POST',
					path: `/Sessions/${encodeSegment(sessionId)}/Playing/${encodeSegment(command)}`,
					query: params,
					send: (signal) =>
						getSessionApi(api).sendPlaystateCommand({ sessionId, command, ...params }, { signal })
				},
				requestOptions
			);
		},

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

		syncPlayBuffering(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Buffering',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayBuffering({ bufferRequestDto: request }, { signal })
				},
				requestOptions
			);
		},

		syncPlayMovePlaylistItem(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/MovePlaylistItem',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayMovePlaylistItem(
							{ movePlaylistItemRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayPreviousItem(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/PreviousItem',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayPreviousItem(
							{ previousItemRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlayQueue(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/Queue',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayQueue({ queueRequestDto: request }, { signal })
				},
				requestOptions
			);
		},

		syncPlayRemoveFromPlaylist(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/RemoveFromPlaylist',
					send: (signal) =>
						getSyncPlayApi(api).syncPlayRemoveFromPlaylist(
							{ removeFromPlaylistRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlaySetIgnoreWait(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/SetIgnoreWait',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySetIgnoreWait(
							{ ignoreWaitRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlaySetNewQueue(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/SetNewQueue',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySetNewQueue({ playRequestDto: request }, { signal })
				},
				requestOptions
			);
		},

		syncPlaySetPlaylistItem(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/SetPlaylistItem',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySetPlaylistItem(
							{ setPlaylistItemRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlaySetRepeatMode(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/SetRepeatMode',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySetRepeatMode(
							{ setRepeatModeRequestDto: request },
							{ signal }
						)
				},
				requestOptions
			);
		},

		syncPlaySetShuffleMode(request, requestOptions) {
			return run(
				{
					method: 'POST',
					path: '/SyncPlay/SetShuffleMode',
					send: (signal) =>
						getSyncPlayApi(api).syncPlaySetShuffleMode(
							{ setShuffleModeRequestDto: request },
							{ signal }
						)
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
		},

		subscribeSessionCommands(handlers) {
			return api.subscribe(
				[
					OutboundWebSocketMessageType.GeneralCommand,
					OutboundWebSocketMessageType.Playstate
				],
				(message) => {
					if (!message.Data) return;

					if (message.MessageType === OutboundWebSocketMessageType.GeneralCommand) {
						handlers.onGeneralCommand?.(message.Data as GeneralCommand);
					} else if (message.MessageType === OutboundWebSocketMessageType.Playstate) {
						handlers.onPlaystate?.(message.Data as PlaystateRequest);
					}
				}
			);
		}
	};
}

export type {
	BufferRequestDto,
	ClientCapabilitiesDto,
	GeneralCommand,
	GroupInfoDto,
	GroupUpdate,
	IgnoreWaitRequestDto,
	MessageCommand,
	MovePlaylistItemRequestDto,
	PlayRequestDto,
	PlaystateRequest,
	PreviousItemRequestDto,
	QueueRequestDto,
	ReadyRequestDto,
	RemoveFromPlaylistRequestDto,
	SendCommand,
	SessionInfoDto,
	SetPlaylistItemRequestDto,
	SetRepeatModeRequestDto,
	SetShuffleModeRequestDto
};
export type { PlayCommand, PlaystateCommand } from '@jellyfin/sdk/lib/generated-client/models';
export type { SessionApiGetSessionsRequest };
