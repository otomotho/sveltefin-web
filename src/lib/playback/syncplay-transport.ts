/**
 * Adaptateur SyncPlay entre la couche API (`$lib/api`) et la machine
 * `syncplay.ts` (#41).
 *
 * Les messages WebSocket `SyncPlayCommand` / `SyncPlayGroupUpdate`
 * (`jellyfin-web@6d967b1/src/scripts/serverNotifications.js:198-203`) sont
 * normalisés en types internes ; les commandes HTTP passent par les méthodes
 * additives du client, donc par le même pipeline `run()` (trace, timeout,
 * abort, erreurs discriminées).
 */
import type { GroupInfoDto, GroupUpdate, SendCommand } from '#lib/api/index.js';
import type { JellyfinApiClient } from '#lib/api/index.js';
import {
	TICKS_PER_MILLISECOND,
	type SyncPlayClockSample,
	type SyncPlayCommand,
	type SyncPlayCommandType,
	type SyncPlayGroupInfo,
	type SyncPlayGroupState,
	type SyncPlayGroupUpdate,
	type SyncPlayPlaybackStatus,
	type SyncPlayTransport
} from './syncplay.js';

const COMMANDS: readonly SyncPlayCommandType[] = [
	'Pause',
	'Unpause',
	'Seek',
	'Stop',
	'Next'
];

function parseTime(value: string | null | undefined): number | null {
	if (!value) return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
}

function mapGroup(dto: GroupInfoDto): SyncPlayGroupInfo {
	return {
		groupId: dto.GroupId ?? '',
		groupName: dto.GroupName ?? '',
		state: (dto.State as SyncPlayGroupState | undefined) ?? 'Idle',
		participants: dto.Participants ?? [],
		lastUpdatedAt: parseTime(dto.LastUpdatedAt)
	};
}

function mapCommand(data: SendCommand): SyncPlayCommand | null {
	const command = data.Command as SyncPlayCommandType | undefined;
	if (!command || !COMMANDS.includes(command)) return null;

	return {
		command,
		when: parseTime(data.When) ?? Date.now(),
		emittedAt: parseTime(data.EmittedAt),
		positionTicks: data.PositionTicks ?? null,
		playlistItemId: data.PlaylistItemId ?? null
	};
}

function mapGroupUpdate(update: GroupUpdate): SyncPlayGroupUpdate | null {
	switch (update.Type) {
		case 'GroupJoined':
			return update.Data ? { type: 'GroupJoined', group: mapGroup(update.Data) } : null;
		case 'GroupLeft':
			return { type: 'GroupLeft' };
		case 'NotInGroup':
			return { type: 'NotInGroup' };
		case 'UserJoined':
			return update.Data == null ? null : { type: 'UserJoined', participant: update.Data };
		case 'UserLeft':
			return update.Data == null ? null : { type: 'UserLeft', participant: update.Data };
		case 'StateUpdate':
			return {
				type: 'StateUpdate',
				state: (update.Data?.State as SyncPlayGroupState | undefined) ?? null,
				reason: update.Data?.Reason ?? null
			};
		default:
			return null;
	}
}

/** Adapte le client Jellyfin à l'interface `SyncPlayTransport`. */
export function createSyncPlayTransport(client: JellyfinApiClient): SyncPlayTransport {
	return {
		async listGroups() {
			const groups = await client.getSyncPlayGroups();
			return groups.map(mapGroup);
		},

		async createGroup(groupName) {
			return mapGroup(await client.createSyncPlayGroup(groupName));
		},

		async joinGroup(groupId) {
			await client.joinSyncPlayGroup(groupId);
			return mapGroup(await client.getSyncPlayGroup(groupId));
		},

		async leaveGroup() {
			await client.leaveSyncPlayGroup();
		},

		async getGroup(groupId) {
			return mapGroup(await client.getSyncPlayGroup(groupId));
		},

		async ping() {
			const requestSent = Date.now();
			const response = await client.getUtcTime();
			const responseReceived = Date.now();

			return {
				requestSent,
				requestReceived: parseTime(response.RequestReceptionTime) ?? requestSent,
				responseSent: parseTime(response.ResponseTransmissionTime) ?? responseReceived,
				responseReceived
			} satisfies SyncPlayClockSample;
		},

		async sendPing(ping) {
			await client.syncPlayPing(ping);
		},

		async ready(status: SyncPlayPlaybackStatus) {
			const when = status.when ?? Date.now();
			await client.syncPlayReady({
				When: new Date(when).toISOString(),
				PositionTicks: Math.round(status.positionTicks),
				IsPlaying: status.playing,
				PlaylistItemId: status.playlistItemId ?? undefined
			});
		},

		async pause() {
			await client.syncPlayPause();
		},

		async unpause() {
			await client.syncPlayUnpause();
		},

		async seek(positionTicks) {
			await client.syncPlaySeek(Math.round(positionTicks));
		},

		async next(playlistItemId) {
			await client.syncPlayNextItem(playlistItemId ?? '');
		},

		async stop() {
			await client.syncPlayStop();
		},

		subscribe(handlers) {
			return client.subscribeSyncPlay({
				onCommand: (data) => {
					const command = mapCommand(data);
					if (command) handlers.onCommand?.(command);
				},
				onGroupUpdate: (update) => {
					const normalized = mapGroupUpdate(update);
					if (normalized) handlers.onGroupUpdate?.(normalized);
				}
			});
		}
	};
}

/** Ticks par seconde, exposé aux ponts média. */
export const SYNC_PLAY_TICKS_PER_SECOND = TICKS_PER_MILLISECOND * 1_000;
