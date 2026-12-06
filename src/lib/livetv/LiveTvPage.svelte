<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';

	import {
		createJellyfinApiClient,
		type BaseItemDto,
		type JellyfinApiClient
	} from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ConfirmDialog from '#lib/playlists/ConfirmDialog.svelte';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import ChannelList from './ChannelList.svelte';
	import { createDvrStore } from './dvr-store.svelte.js';
	import GuideGrid from './GuideGrid.svelte';
	import ProgramPanel from './ProgramPanel.svelte';
	import RecordingsTab from './RecordingsTab.svelte';
	import ScheduleTab from './ScheduleTab.svelte';
	import SeriesTab from './SeriesTab.svelte';
	import { suggestionLimit } from './suggestions.js';
	import SuggestedSections from './SuggestedSections.svelte';
	import { createLiveTvStore } from './store.svelte.js';

	/** Les six onglets de la référence, dans son ordre (`livetvsuggested.js:getTabs`). */
	type Tab = 'programs' | 'guide' | 'channels' | 'recordings' | 'schedule' | 'series';

	type ConfirmKind = 'delete-recording' | 'cancel-timer' | 'cancel-series';

	interface ConfirmState {
		readonly kind: ConfirmKind;
		readonly id: string;
		readonly name: string;
	}

	/** Forme minimale partagée par `TimerInfoDto` et `SeriesTimerInfoDto`. */
	interface NamedTimer {
		readonly Id?: string | null;
		readonly Name?: string | null;
	}

	let {
		client: clientProp = undefined,
		userId: userIdProp = undefined,
		storage = undefined,
		initialTab = 'programs',
		now = undefined
	}: {
		client?: JellyfinApiClient | null;
		userId?: string | null;
		storage?: StorageLike | null;
		initialTab?: Tab;
		/** Horloge injectable en test ; `Date.now` sinon. */
		now?: () => number;
	} = $props();

	const i18n = getI18nStore();
	const session = getSessionStore();

	const { resolvedClient, store, dvrStore } = untrack(() => {
		const storageLike = storage === undefined ? defaultStorage() : storage;

		function resolveClient(): JellyfinApiClient | null {
			const credentials = readCredentials(storageLike);
			const server =
				(session.serverId
					? credentials.Servers.find((entry) => entry.Id === session.serverId)
					: undefined) ?? getLastUsedServer(credentials);
			const baseUrl = server ? getServerAddress(server) : undefined;

			if (!server?.AccessToken || !baseUrl) return null;

			return createJellyfinApiClient({
				baseUrl,
				accessToken: server.AccessToken,
				deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
			});
		}

		const resolvedClient = clientProp !== undefined ? clientProp : resolveClient();
		const resolvedUserId = userIdProp ?? session.currentUser?.id ?? null;
		// `getLimit()` de la référence : 9 en desktop, 24 en grille défilante.
		const desktop =
			typeof window === 'undefined' || typeof window.matchMedia !== 'function'
				? true
				: window.matchMedia('(min-width: 768px)').matches;

		return {
			resolvedClient,
			store: createLiveTvStore({
				client: resolvedClient,
				userId: resolvedUserId,
				now,
				suggestionsLimit: suggestionLimit(desktop)
			}),
			dvrStore: createDvrStore({ client: resolvedClient, userId: resolvedUserId })
		};
	});

	let tab = $state<Tab>(untrack(() => initialTab));
	let selectedProgram = $state.raw<BaseItemDto | null>(null);
	let programDetail = $state.raw<BaseItemDto | null>(null);
	let panelAction = $state<HTMLAnchorElement | null>(null);
	let lastTrigger: HTMLElement | null = null;

	// Actions DVR : un seul dialogue de confirmation, ouvert par l'onglet ou le
	// panneau programme (comme `confirm/confirm` de la référence).
	let confirmState = $state.raw<ConfirmState | null>(null);
	let confirmBusy = $state(false);
	let actionError = $state<string | null>(null);
	let panelBusy = $state(false);
	let panelMessage = $state<string | null>(null);

	const programInfo = $derived(programDetail ?? selectedProgram);
	const selectedChannel = $derived(
		programInfo
			? (store.channels.find((channel) => channel.Id === programInfo?.ChannelId) ?? null)
			: null
	);
	const playHref = $derived(
		programInfo?.ChannelId
			? `#/video?${new URLSearchParams({ id: programInfo.ChannelId }).toString()}`
			: '#/livetv'
	);
	const confirmContent = $derived.by(() => {
		const state = confirmState;
		if (!state) return null;

		if (state.kind === 'delete-recording') {
			return {
				title: i18n.t('HeaderDeleteItem'),
				message: i18n.t('ConfirmDeleteItemByName', [state.name]),
				confirmLabel: i18n.t('Delete'),
				cancelLabel: i18n.t('ButtonCancel')
			};
		}

		if (state.kind === 'cancel-timer') {
			return {
				title: i18n.t('HeaderCancelRecording'),
				message: i18n.t('MessageConfirmRecordingCancellation'),
				confirmLabel: i18n.t('HeaderCancelRecording'),
				cancelLabel: i18n.t('HeaderKeepRecording')
			};
		}

		return {
			title: i18n.t('HeaderCancelSeries'),
			message: i18n.t('MessageConfirmRecordingCancellation'),
			confirmLabel: i18n.t('HeaderCancelSeries'),
			cancelLabel: i18n.t('HeaderKeepSeries')
		};
	});

	async function loadProgramDetail(programId: string): Promise<void> {
		try {
			const detail = await dvrStore.getProgram(programId);
			if (detail && selectedProgram?.Id === programId) programDetail = detail;
		} catch {
			// La fiche de la grille suffit : pas de détail, pas de boutons à jour.
		}
	}

	async function openProgram(program: BaseItemDto, trigger: HTMLElement): Promise<void> {
		lastTrigger = trigger;
		selectedProgram = program;
		programDetail = null;
		panelMessage = null;
		await tick();
		panelAction?.focus();
		if (program.Id) void loadProgramDetail(program.Id);
	}

	async function closeProgram(): Promise<void> {
		selectedProgram = null;
		programDetail = null;
		panelMessage = null;
		await tick();
		lastTrigger?.focus();
		lastTrigger = null;
	}

	function requestDeleteRecording(recording: BaseItemDto): void {
		if (!recording.Id) return;
		confirmState = { kind: 'delete-recording', id: recording.Id, name: recording.Name ?? '' };
	}

	function requestCancelTimer(timer: NamedTimer): void {
		if (!timer.Id) return;
		confirmState = { kind: 'cancel-timer', id: timer.Id, name: timer.Name ?? '' };
	}

	function requestCancelSeries(timer: NamedTimer): void {
		if (!timer.Id) return;
		confirmState = { kind: 'cancel-series', id: timer.Id, name: timer.Name ?? '' };
	}

	async function runConfirm(): Promise<void> {
		const pending = confirmState;
		if (!pending || confirmBusy) return;

		confirmBusy = true;
		actionError = null;
		try {
			if (pending.kind === 'delete-recording') {
				await dvrStore.deleteRecording(pending.id);
				await dvrStore.loadRecordings(true);
			} else if (pending.kind === 'cancel-timer') {
				await dvrStore.cancelTimer(pending.id);
				await Promise.all([dvrStore.loadTimers(true), dvrStore.loadSeriesTimers(true)]);
				panelMessage = i18n.t('RecordingCancelled');
			} else {
				await dvrStore.cancelSeriesTimer(pending.id);
				await Promise.all([
					dvrStore.loadSeriesTimers(true),
					dvrStore.loadTimers(true),
					dvrStore.loadRecordings(true)
				]);
				panelMessage = i18n.t('SeriesCancelled');
			}
			if (selectedProgram?.Id) await loadProgramDetail(selectedProgram.Id);
			confirmState = null;
		} catch {
			confirmState = null;
			actionError = i18n.t('App.LiveTvActionFailed');
		} finally {
			confirmBusy = false;
		}
	}

	/** Bascule « Enregistrer » / « Ne pas enregistrer » (ou « Arrêter » en cours). */
	async function toggleRecord(): Promise<void> {
		const info = programInfo;
		if (!info?.Id || panelBusy) return;

		if (info.TimerId && info.Status !== 'Cancelled') {
			requestCancelTimer({ Id: info.TimerId, Name: info.Name ?? '' });
			return;
		}

		panelBusy = true;
		panelMessage = null;
		actionError = null;
		try {
			await dvrStore.createTimerForProgram(info.Id);
			panelMessage = i18n.t('RecordingScheduled');
			await loadProgramDetail(info.Id);
		} catch {
			panelMessage = i18n.t('App.LiveTvActionFailed');
		} finally {
			panelBusy = false;
		}
	}

	/** Bascule « Enregistrer la série » / « Annuler la série ». */
	async function toggleSeries(): Promise<void> {
		const info = programInfo;
		if (!info?.Id || panelBusy) return;

		if (info.SeriesTimerId) {
			requestCancelSeries({ Id: info.SeriesTimerId, Name: info.Name ?? '' });
			return;
		}

		panelBusy = true;
		panelMessage = null;
		actionError = null;
		try {
			await dvrStore.createSeriesTimerForProgram(info.Id);
			panelMessage = i18n.t('SeriesRecordingScheduled');
			await loadProgramDetail(info.Id);
		} catch {
			panelMessage = i18n.t('App.LiveTvActionFailed');
		} finally {
			panelBusy = false;
		}
	}

	function refresh(): void {
		actionError = null;
		if (tab === 'recordings') {
			void dvrStore.loadRecordings(true);
			return;
		}
		if (tab === 'schedule') {
			void dvrStore.loadTimers(true);
			return;
		}
		if (tab === 'series') {
			void dvrStore.loadSeriesTimers(true);
			return;
		}
		void store.refresh();
	}

	onMount(() => {
		void store.load();
	});

	// Chargement paresseux, à l'activation de l'onglet, comme `preLoadTab` de la
	// référence. `loadX()` sans `force` ne relance pas une collection déjà prête.
	$effect(() => {
		if (tab === 'recordings') void dvrStore.loadRecordings();
		else if (tab === 'schedule') void dvrStore.loadTimers();
		else if (tab === 'series') void dvrStore.loadSeriesTimers();
	});

	onDestroy(() => {
		store.destroy();
		dvrStore.destroy();
	});
</script>

<div class="livetv-page" data-testid="livetv-page">
	<header class="page-header">
		<div class="title-row">
			<h1>{i18n.t('LiveTV')}</h1>
			{#if store.status === 'ready'}
				<button type="button" class="refresh" onclick={refresh}>
					{i18n.t('Refresh')}
				</button>
			{/if}
		</div>

		{#if store.status === 'ready'}
			<div class="tabs" role="tablist" aria-label={i18n.t('LiveTV')}>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'programs'}
					aria-selected={tab === 'programs'}
					onclick={() => (tab = 'programs')}
				>
					{i18n.t('Programs')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'guide'}
					aria-selected={tab === 'guide'}
					onclick={() => (tab = 'guide')}
				>
					{i18n.t('Guide')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'channels'}
					aria-selected={tab === 'channels'}
					onclick={() => (tab = 'channels')}
				>
					{i18n.t('Channels')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'recordings'}
					aria-selected={tab === 'recordings'}
					onclick={() => (tab = 'recordings')}
				>
					{i18n.t('Recordings')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'schedule'}
					aria-selected={tab === 'schedule'}
					onclick={() => (tab = 'schedule')}
				>
					{i18n.t('Schedule')}
				</button>
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={tab === 'series'}
					aria-selected={tab === 'series'}
					onclick={() => (tab = 'series')}
				>
					{i18n.t('Series')}
				</button>
			</div>
		{/if}
	</header>

	{#if actionError}
		<p class="action-error" role="alert">{actionError}</p>
	{/if}

	{#if selectedProgram}
		<ProgramPanel
			program={programInfo ?? selectedProgram}
			channelName={selectedChannel?.Name ?? ''}
			{playHref}
			now={store.nowMs()}
			busy={panelBusy}
			feedback={panelMessage}
			onToggleRecord={resolvedClient ? toggleRecord : undefined}
			onToggleSeries={resolvedClient ? toggleSeries : undefined}
			onClose={closeProgram}
		/>
	{/if}

	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="state-block">
			<Loading variant="cards" />
		</div>
	{:else if store.status === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.error}
				title={i18n.t('App.LiveTvErrorTitle')}
				message={i18n.t('App.LiveTvErrorHelp')}
				headingLevel={1}
				onRetry={() => store.retry()}
			/>
		</div>
	{:else if store.status === 'empty'}
		<div class="state-block" data-testid="livetv-empty">
			<Empty
				title={i18n.t('App.LiveTvEmptyTitle')}
				description={i18n.t('App.LiveTvEmptyHelp')}
				headingLevel={2}
			/>
		</div>
	{:else if tab === 'programs'}
		<SuggestedSections
			sections={store.suggestions}
			baseUrl={resolvedClient?.baseUrl ?? ''}
			accessToken={resolvedClient?.accessToken}
		/>
	{:else if tab === 'channels'}
		<ChannelList
			entries={store.entries}
			baseUrl={resolvedClient?.baseUrl ?? ''}
			accessToken={resolvedClient?.accessToken}
		/>
	{:else if tab === 'recordings'}
		<RecordingsTab
			store={dvrStore}
			baseUrl={resolvedClient?.baseUrl ?? ''}
			accessToken={resolvedClient?.accessToken}
			onDelete={requestDeleteRecording}
		/>
	{:else if tab === 'schedule'}
		<ScheduleTab store={dvrStore} onCancel={requestCancelTimer} />
	{:else if tab === 'series'}
		<SeriesTab store={dvrStore} onCancel={requestCancelSeries} />
	{:else if store.programsStatus === 'error'}
		<div class="state-block">
			<ErrorState
				error={store.programsError}
				title={i18n.t('App.LiveTvErrorTitle')}
				message={i18n.t('App.LiveTvErrorHelp')}
				headingLevel={2}
				onRetry={() => store.selectDate(store.selectedDate)}
			/>
		</div>
	{:else}
		<GuideGrid {store} onSelectProgram={openProgram} />
	{/if}

	{#if store.programsStatus === 'error' && tab === 'channels'}
		<p class="programs-error" role="status">{i18n.t('App.LiveTvErrorHelp')}</p>
	{/if}
</div>

{#if confirmContent}
	<ConfirmDialog
		open={confirmState !== null}
		title={confirmContent.title}
		message={confirmContent.message}
		confirmLabel={confirmContent.confirmLabel}
		cancelLabel={confirmContent.cancelLabel}
		busy={confirmBusy}
		onClose={() => {
			if (!confirmBusy) confirmState = null;
		}}
		onConfirm={() => void runConfirm()}
	/>
{/if}

<style>
	.livetv-page {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.title-row {
		display: flex;
		gap: var(--space-16);
		align-items: center;
		justify-content: space-between;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
	}

	.refresh {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.refresh:hover {
		border-color: var(--color-accent);
	}

	.refresh:focus-visible,
	.tab:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.tab {
		flex: 0 0 auto;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-16);
		cursor: pointer;
	}

	.tab:hover {
		border-color: var(--color-accent);
	}

	.tab.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	.state-block {
		width: 100%;
	}

	.programs-error,
	.action-error {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.action-error {
		color: var(--color-danger, var(--color-text-muted));
	}

	@media (min-width: 768px) {
		.livetv-page {
			gap: var(--space-24);
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1280px) {
		.livetv-page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}

	@media (min-width: 1920px) {
		h1 {
			font-size: var(--font-size-40);
		}

		.refresh,
		.tab {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
