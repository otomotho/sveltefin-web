import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';
import { tick } from 'svelte';

import type {
	ActivityLogEntryQueryResult,
	ItemCounts,
	JellyfinApiClient,
	SessionInfoDto,
	SystemApiGetLogEntriesRequest,
	SystemInfo,
	SystemStorageDto,
	TaskInfo
} from '#lib/api/index.js';
import HomePage from '../../src/lib/dashboard/home/HomePage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { createManualTimer } from '../helpers/manual-timer';
import { renderWithProviders } from '../helpers/render';

const NOW = Date.parse('2026-12-04T12:00:00.000Z');

const SYSTEM_INFO: SystemInfo = {
	Id: 'server-1',
	ServerName: 'guinness',
	Version: '10.11.0',
	OperatingSystem: 'Linux',
	LocalAddress: '10.50.20.25'
};

const STORAGE: SystemStorageDto = {
	ProgramDataFolder: { Path: '/config' },
	WebFolder: { Path: '/web' },
	ImageCacheFolder: { Path: '/cache/images' },
	CacheFolder: { Path: '/cache' },
	LogFolder: { Path: '/config/log' },
	InternalMetadataFolder: { Path: '/config/metadata' },
	TranscodingTempFolder: { Path: '/cache/transcodes' },
	Libraries: []
};

const EMPTY_COUNTS: ItemCounts = {
	MovieCount: 0,
	SeriesCount: 0,
	EpisodeCount: 0,
	AlbumCount: 0,
	SongCount: 0,
	MusicVideoCount: 0,
	BookCount: 0,
	BoxSetCount: 0
};

const POPULATED_COUNTS: ItemCounts = {
	MovieCount: 148,
	SeriesCount: 24,
	EpisodeCount: 610,
	AlbumCount: 35,
	SongCount: 420,
	MusicVideoCount: 3,
	BookCount: 12,
	BoxSetCount: 8
};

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
		NowPlayingItem: { Id: 'item-1', Name: 'Dune', RunTimeTicks: 10_000_000_000 },
		PlayState: { PositionTicks: 2_500_000_000, IsPaused: false },
		...overrides
	};
}

interface InstallOptions {
	readonly counts?: ItemCounts;
	readonly sessions?: SessionInfoDto[];
	readonly tasks?: TaskInfo[];
	readonly activity?: ActivityLogEntryQueryResult;
	readonly alerts?: ActivityLogEntryQueryResult;
	readonly failSystemInfo?: boolean;
}

interface Installed {
	readonly client: JellyfinApiClient;
	readonly calls: {
		readonly messages: Array<{ id: string; text: string; timeoutMs?: number }>;
		readonly stops: string[];
		readonly starts: string[];
		readonly restarts: number;
		readonly shutdowns: number;
	};
}

function emptyLogs(): ActivityLogEntryQueryResult {
	return { Items: [], TotalRecordCount: 0, StartIndex: 0 };
}

function install(options: InstallOptions = {}): Installed {
	const calls = {
		messages: [] as Array<{ id: string; text: string; timeoutMs?: number }>,
		stops: [] as string[],
		starts: [] as string[],
		restarts: 0,
		shutdowns: 0
	};

	const client = {
		async getSystemInfo(): Promise<SystemInfo> {
			if (options.failSystemInfo) throw new Error('system info failed');
			return SYSTEM_INFO;
		},
		async getItemCounts(): Promise<ItemCounts> {
			return options.counts ?? EMPTY_COUNTS;
		},
		async getSystemStorage(): Promise<SystemStorageDto> {
			return STORAGE;
		},
		async getLogEntries(
			params: SystemApiGetLogEntriesRequest = {}
		): Promise<ActivityLogEntryQueryResult> {
			return params.hasUserId ? (options.activity ?? emptyLogs()) : (options.alerts ?? emptyLogs());
		},
		async getScheduledTasks(): Promise<TaskInfo[]> {
			return options.tasks ?? [];
		},
		async startScheduledTask(id: string): Promise<void> {
			calls.starts.push(id);
		},
		async getSessions(): Promise<SessionInfoDto[]> {
			return options.sessions ?? [];
		},
		async sendSessionMessage(
			id: string,
			message: { Text?: string; TimeoutMs?: number }
		): Promise<void> {
			calls.messages.push({ id, text: message.Text ?? '', timeoutMs: message.TimeoutMs });
		},
		async stopSession(id: string): Promise<void> {
			calls.stops.push(id);
		},
		async restartServer(): Promise<void> {
			calls.restarts += 1;
		},
		async shutdownServer(): Promise<void> {
			calls.shutdowns += 1;
		}
	} as unknown as JellyfinApiClient;

	return { client, calls };
}

function resolution(): MatchedResolution {
	const matched = resolveLocation('#/dashboard');
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

async function renderHome(installed: Installed) {
	const sessionsTimer = createManualTimer();
	const tasksTimer = createManualTimer();
	const view = await renderWithProviders(HomePage, {
		props: {
			resolution: resolution(),
			client: installed.client,
			sessionsTimer,
			tasksTimer,
			now: () => NOW
		}
	});

	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));

	return { view, sessionsTimer, tasksTimer };
}

describe('accueil du dashboard — serveur neuf', () => {
	it('affiche un accueil cohérent, sans bloc vide muet', async () => {
		const { view } = await renderHome(install());

		expect(view.getByTestId('dashboard-page')).toHaveAttribute('data-route-id', 'dashboard');
		expect(view.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeInTheDocument();

		expect(view.getByText('guinness')).toBeInTheDocument();
		expect(view.getByText('10.11.0')).toBeInTheDocument();
		expect(view.getByText('Linux')).toBeInTheDocument();
		expect(view.getByText('10.50.20.25')).toBeInTheDocument();

		const movies = view.getByTestId('item-count-movies');
		expect(within(movies).getByText('0')).toBeInTheDocument();
		expect(within(view.getByTestId('item-count-shows')).getAllByText('0')).toHaveLength(2);

		expect(
			view.getByText('Aucune session active. Personne n’est connecté pour le moment.')
		).toBeInTheDocument();
		expect(view.getByText('Aucune activité récente.')).toBeInTheDocument();
		expect(view.queryByTestId('alerts-log-widget')).not.toBeInTheDocument();
		expect(view.queryByTestId('running-tasks-widget')).not.toBeInTheDocument();

		expect(view.getByText('/config')).toBeInTheDocument();
		expect(view.getByText('/web')).toBeInTheDocument();
	});
});

describe('accueil du dashboard — serveur peuplé', () => {
	it('affiche les compteurs, la session live, la tâche et les alertes', async () => {
		const { view } = await renderHome(
			install({
				counts: POPULATED_COUNTS,
				sessions: [session()],
				tasks: [
					{
						Id: 'task-1',
						Key: 'RefreshLibrary',
						Name: 'Scan des médiathèques',
						State: 'Running',
						CurrentProgressPercentage: 42
					}
				],
				activity: {
					Items: [
						{
							Id: 1,
							Name: 'Alice a démarré une lecture',
							ShortOverview: 'Dune',
							Severity: 'Information',
							Date: new Date(NOW - 60_000).toISOString()
						}
					],
					TotalRecordCount: 1,
					StartIndex: 0
				},
				alerts: {
					Items: [
						{
							Id: 2,
							Name: 'Erreur de transcodage',
							Severity: 'Error',
							Date: new Date(NOW - 3_600_000).toISOString()
						}
					],
					TotalRecordCount: 1,
					StartIndex: 0
				}
			})
		);

		expect(within(view.getByTestId('item-count-movies')).getByText('148')).toBeInTheDocument();
		expect(view.getByText('Salon')).toBeInTheDocument();
		expect(view.getByText('Alice')).toBeInTheDocument();
		expect(within(view.getByTestId('dashboard-session')).getByText('Dune')).toBeInTheDocument();
		expect(
			within(view.getByTestId('dashboard-session')).getByText('Lecture')
		).toBeInTheDocument();

		expect(view.getByTestId('running-tasks-widget')).toBeInTheDocument();
		expect(view.getByText('Scan des médiathèques')).toBeInTheDocument();
		expect(view.getByText('42 %')).toBeInTheDocument();

		expect(view.getByTestId('alerts-log-widget')).toBeInTheDocument();
		expect(view.getByText('Erreur de transcodage')).toBeInTheDocument();
		expect(view.getByText('Alice a démarré une lecture')).toBeInTheDocument();
	});

	it('envoie un message et arrête la session depuis la carte', async () => {
		const installed = install({ sessions: [session()] });
		const { view } = await renderHome(installed);

		await fireEvent.click(view.getByRole('button', { name: 'Envoyer un message à Alice' }));
		const form = view.getByRole('form', { name: 'Envoyer un message à Alice' });
		await fireEvent.input(within(form).getByLabelText('Texte du message'), {
			target: { value: 'Bonsoir' }
		});
		await fireEvent.click(within(form).getByRole('button', { name: 'Envoyer' }));

		await waitFor(() => expect(installed.calls.messages).toHaveLength(1));
		expect(installed.calls.messages[0]).toEqual({
			id: 'session-1',
			text: 'Bonsoir',
			timeoutMs: 5_000
		});

		await fireEvent.click(view.getByRole('button', { name: 'Arrêter la session de Alice' }));
		await waitFor(() => expect(installed.calls.stops).toEqual(['session-1']));
	});

	it('lance le scan des médiathèques depuis l’en-tête serveur', async () => {
		const installed = install({
			tasks: [
				{
					Id: 'task-1',
					Key: 'RefreshLibrary',
					Name: 'Scan des médiathèques',
					State: 'Idle'
				}
			]
		});
		const { view } = await renderHome(installed);

		await fireEvent.click(
			view.getByRole('button', { name: 'Actualiser toutes les médiathèques' })
		);

		await waitFor(() => expect(installed.calls.starts).toEqual(['task-1']));
	});

	it('confirme le redémarrage et l’extinction du serveur', async () => {
		const installed = install();
		const { view } = await renderHome(installed);

		await fireEvent.click(view.getByRole('button', { name: 'Redémarrer' }));
		const restart = view.getByRole('dialog', { name: 'Redémarrer' });
		await fireEvent.click(within(restart).getByRole('button', { name: 'Redémarrer' }));
		await waitFor(() => expect(installed.calls.restarts).toBe(1));

		await fireEvent.click(view.getByRole('button', { name: 'Éteindre' }));
		const shutdown = view.getByRole('dialog', { name: 'Éteindre' });
		await fireEvent.click(within(shutdown).getByRole('button', { name: 'Éteindre' }));
		await waitFor(() => expect(installed.calls.shutdowns).toBe(1));
	});

	it('affiche l’erreur d’une section sans casser les autres', async () => {
		const { view } = await renderHome(install({ failSystemInfo: true, counts: POPULATED_COUNTS }));

		expect(
			view.getByText('Impossible de charger les informations du serveur.')
		).toBeInTheDocument();
		expect(within(view.getByTestId('item-count-movies')).getByText('148')).toBeInTheDocument();
	});

	it('arrête les minuteurs au démontage', async () => {
		const { view, sessionsTimer, tasksTimer } = await renderHome(
			install({
				sessions: [session()],
				tasks: [{ Id: 'task-1', Name: 'Scan', State: 'Running' }]
			})
		);

		expect(sessionsTimer.pendingCount).toBe(1);
		expect(tasksTimer.pendingCount).toBe(1);

		view.unmount();

		expect(sessionsTimer.pendingCount).toBe(0);
		expect(tasksTimer.pendingCount).toBe(0);
	});
});
