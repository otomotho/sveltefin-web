import { describe, expect, it } from 'bun:test';

import type {
	ItemCounts,
	SessionInfoDto,
	SystemStorageDto,
	TaskInfo
} from '#lib/api/index.js';
import {
	MIN_SESSION_ACTIVE_MS,
	buildLiveSessions,
	filterSessions,
	formatRelativeDate,
	formatTicks,
	itemCountCards,
	runningTasks,
	serverPaths,
	taskPercent
} from '../../src/lib/dashboard/home/model.js';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

function session(overrides: Partial<SessionInfoDto> = {}): SessionInfoDto {
	return {
		Id: 'session-1',
		UserId: 'user-1',
		UserName: 'Alice',
		DeviceId: 'device-a',
		DeviceName: 'Salon',
		Client: 'Jellyfin Web',
		ApplicationVersion: '10.11.0',
		DeviceType: 'Desktop',
		ServerId: 'server-1',
		SupportsRemoteControl: true,
		LastActivityDate: new Date(NOW - 10_000).toISOString(),
		NowPlayingItem: {
			Id: 'item-1',
			Name: 'Dune',
			SeriesName: 'Dune',
			ProductionYear: 2021,
			RunTimeTicks: 10_000_000_000
		},
		PlayState: { PositionTicks: 2_500_000_000, IsPaused: false },
		...overrides
	};
}

describe('accueil du dashboard — sessions live', () => {
	it('garde une session active récente avec un média ou un utilisateur', () => {
		const sessions = filterSessions(
			[
				session(),
				session({ Id: 'old', LastActivityDate: new Date(NOW - MIN_SESSION_ACTIVE_MS - 1).toISOString() }),
				session({ Id: 'no-date', LastActivityDate: undefined }),
				session({ Id: 'anonymous', UserId: undefined, NowPlayingItem: undefined })
			],
			NOW
		);

		expect(sessions.map((entry) => entry.Id)).toEqual(['session-1']);
	});

	it('normalise une session : état, progression, libellés et capacités', () => {
		const [live] = buildLiveSessions([session()], NOW);

		expect(live).toMatchObject({
			id: 'session-1',
			userName: 'Alice',
			deviceName: 'Salon',
			clientLabel: 'Jellyfin Web 10.11.0',
			mediaTitle: 'Dune',
			mediaSubtitle: 'Dune · 2021',
			state: 'playing',
			progressPercent: 25,
			positionLabel: '0:04:10',
			durationLabel: '0:16:40',
			canMessage: true,
			canStop: true,
			glyph: 'desktop'
		});
	});

	it('distingue la pause et la session connectée sans lecture', () => {
		const [paused, idle] = buildLiveSessions(
			[
				session({ Id: 'paused', PlayState: { PositionTicks: 0, IsPaused: true } }),
				session({
					Id: 'idle',
					NowPlayingItem: undefined,
					PlayState: undefined
				})
			],
			NOW
		);

		expect(paused?.state).toBe('paused');
		expect(paused?.canStop).toBe(true);
		expect(idle?.state).toBe('idle');
		expect(idle?.mediaTitle).toBe('');
		expect(idle?.progressPercent).toBeNull();
		expect(idle?.canStop).toBe(false);
	});

	it('trie lecture, pause, connectées puis par nom', () => {
		const sessions = buildLiveSessions(
			[
				session({ Id: 'idle', UserName: 'Zoé', NowPlayingItem: undefined }),
				session({ Id: 'paused', UserName: 'Bob', PlayState: { IsPaused: true } }),
				session({ Id: 'playing-b', UserName: 'Bob' }),
				session({ Id: 'playing-a', UserName: 'Alice' })
			],
			NOW
		);

		expect(sessions.map((entry) => entry.id)).toEqual([
			'playing-a',
			'playing-b',
			'paused',
			'idle'
		]);
	});

	it('formate les ticks et la date relative', () => {
		expect(formatTicks(2_500_000_000)).toBe('0:04:10');
		expect(formatTicks(650_000_000)).toBe('1:05');
		expect(formatTicks(undefined)).toBe('');
		expect(formatRelativeDate(new Date(NOW - 3 * 3_600_000).toISOString(), 'fr', NOW)).toBe(
			'il y a 3 heures'
		);
		expect(formatRelativeDate('pas une date', 'fr', NOW)).toBe('');
	});
});

describe('accueil du dashboard — tâches, compteurs et chemins', () => {
	it('ne retient que les tâches en cours et borne leur progression', () => {
		const tasks: TaskInfo[] = [
			{ Id: 'task-1', Name: 'Scan', State: 'Running', CurrentProgressPercentage: 42.4 },
			{ Id: 'task-2', Name: 'Idle', State: 'Idle' },
			{ Id: 'task-3', Name: 'Stop', State: 'Cancelling', CurrentProgressPercentage: 120 }
		];

		expect(runningTasks(tasks).map((task) => task.Id)).toEqual(['task-1']);
		expect(taskPercent(tasks[0]!)).toBe(42);
		expect(taskPercent(tasks[2]!)).toBeNull();
		expect(taskPercent({ Id: 'task-4', Name: 'Sans progrès', State: 'Running' })).toBeNull();
	});

	it('affiche six cartes de compteurs, zéros compris, pour un serveur neuf', () => {
		const counts: ItemCounts = {
			MovieCount: 0,
			SeriesCount: 0,
			EpisodeCount: 0,
			AlbumCount: 0,
			SongCount: 0,
			MusicVideoCount: 0,
			BookCount: 0,
			BoxSetCount: 0
		};

		const cards = itemCountCards(counts);

		expect(cards).toHaveLength(6);
		expect(cards.flatMap((card) => card.metrics.map((metric) => metric.value))).toEqual([
			0, 0, 0, 0, 0, 0, 0, 0
		]);
		expect(cards.map((card) => card.id)).toEqual([
			'movies',
			'shows',
			'music',
			'music-videos',
			'books',
			'collections'
		]);
	});

	it('reprend les compteurs fournis par le serveur', () => {
		const cards = itemCountCards({
			MovieCount: 12,
			SeriesCount: 3,
			EpisodeCount: 40,
			AlbumCount: 7,
			SongCount: 80,
			MusicVideoCount: 1,
			BookCount: 4,
			BoxSetCount: 2
		});

		expect(cards[0]?.metrics).toEqual([{ labelKey: 'Movies', value: 12 }]);
		expect(cards[1]?.metrics).toEqual([
			{ labelKey: 'Series', value: 3 },
			{ labelKey: 'Episodes', value: 40 }
		]);
	});

	it('liste les chemins de la référence et calcule l’occupation', () => {
		const storage: SystemStorageDto = {
			ProgramDataFolder: { Path: '/config', UsedSpace: 1024, FreeSpace: 3072 },
			WebFolder: { Path: '/web' },
			ImageCacheFolder: { Path: '/cache/images' },
			CacheFolder: { Path: '/cache' },
			LogFolder: { Path: '/config/log' },
			InternalMetadataFolder: { Path: '/config/metadata' },
			TranscodingTempFolder: { Path: '/cache/transcodes' },
			Libraries: []
		};

		const paths = serverPaths(storage);

		expect(paths.map((entry) => entry.labelKey)).toEqual([
			'LabelCache',
			'LabelImageCache',
			'LabelProgramData',
			'LabelLogs',
			'LabelMetadata',
			'LabelTranscodes',
			'LabelWeb'
		]);
		expect(paths[2]).toMatchObject({
			path: '/config',
			usedSpace: 1024,
			freeSpace: 3072,
			usedPercent: 25
		});
		expect(paths[0]).toMatchObject({ path: '/cache', usedSpace: undefined });
		expect(serverPaths(null)).toEqual([]);
	});
});
