<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { BackupManifestDto, BackupOptionsDto, JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import ConfirmDialog from '#lib/dashboard/plugins/ConfirmDialog.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import BackupsDialog from './BackupsDialog.svelte';
	import { resolveBackupsClient } from './client.js';
	import {
		backupIdentity,
		backupOptionsFromSelection,
		formatBackupDate,
		runningTaskNames
	} from './model.js';
	import { createBackupsStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		pollMs = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		/** Rythme de la sonde « serveur revenu » ; exposé pour les tests. */
		pollMs?: number | undefined;
	} = $props();

	const i18n = getI18nStore();
	const store = untrack(() =>
		createBackupsStore({ client: resolveBackupsClient(clientProp), pollMs })
	);

	let createOpen = $state(false);
	let metadata = $state(false);
	let subtitles = $state(false);
	let trickplay = $state(false);
	let pendingOptions = $state<BackupOptionsDto | null>(null);
	let confirmTasksOpen = $state(false);
	let details = $state<BackupManifestDto | null>(null);
	let restoreTarget = $state<BackupManifestDto | null>(null);
	let restoreConfirmOpen = $state(false);
	let copied = $state(false);
	let copyError = $state(false);
	let failure = $state<'create' | 'restore' | null>(null);

	const failureMessage = $derived(
		failure === 'create'
			? i18n.t('App.BackupsCreateError')
			: failure === 'restore'
				? i18n.t('App.BackupsRestoreError')
				: null
	);
	const restoreBusy = $derived(
		store.restorePhase === 'starting' || store.restorePhase === 'waiting'
	);
	const tasksSummary = $derived(runningTaskNames([...store.runningTasks]));

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	function label(entry: BackupManifestDto): string {
		return formatBackupDate(entry.DateCreated, i18n.locale) || entry.Path;
	}

	function openCreate(): void {
		metadata = false;
		subtitles = false;
		trickplay = false;
		failure = null;
		createOpen = true;
	}

	function closeCreate(): void {
		if (store.creating) return;
		createOpen = false;
	}

	function submitCreate(event: SubmitEvent): void {
		event.preventDefault();
		const options = backupOptionsFromSelection({ metadata, subtitles, trickplay });
		createOpen = false;

		// La référence demande une confirmation quand des tâches tournent déjà.
		if (store.runningTasks.length > 0) {
			pendingOptions = options;
			confirmTasksOpen = true;
			return;
		}

		void startCreate(options);
	}

	async function startCreate(options: BackupOptionsDto): Promise<void> {
		confirmTasksOpen = false;
		pendingOptions = null;
		failure = null;

		const result = await store.create(options);
		if (!result.ok) failure = 'create';
	}

	function confirmTasks(): void {
		const options = pendingOptions;
		if (!options) return;
		void startCreate(options);
	}

	function cancelTasks(): void {
		confirmTasksOpen = false;
		pendingOptions = null;
	}

	function openDetails(entry: BackupManifestDto): void {
		copied = false;
		copyError = false;
		details = entry;
	}

	function closeDetails(): void {
		details = null;
	}

	async function copyPath(): Promise<void> {
		const path = details?.Path;
		if (!path) return;

		try {
			await navigator.clipboard.writeText(path);
			copied = true;
			copyError = false;
		} catch {
			copied = false;
			copyError = true;
		}
	}

	function askRestore(entry: BackupManifestDto): void {
		failure = null;
		restoreTarget = entry;
		restoreConfirmOpen = true;
	}

	function cancelRestore(): void {
		if (store.restorePhase === 'starting') return;
		restoreConfirmOpen = false;
		restoreTarget = null;
	}

	async function confirmRestore(): Promise<void> {
		const target = restoreTarget;
		restoreConfirmOpen = false;
		restoreTarget = null;
		if (!target?.Path) return;

		const result = await store.restore(target.Path);
		if (!result.ok) failure = 'restore';
	}

	function dismissRestore(): void {
		store.resetRestore();
	}
</script>

<DashboardShell {resolution}>
	<div class="backups" data-testid="backups-page" data-route-id={resolution.route.id}>
		<p class="help">{i18n.t('HeaderBackupsHelp')}</p>

		{#if failureMessage}
			<p class="alert" role="alert">{failureMessage}</p>
		{/if}

		{#if store.restorePhase === 'success'}
			<div class="notice" role="status">
				<span>{i18n.t('MessageRestoreSuccess')}</span>
				<button class="secondary notice-close" type="button" onclick={dismissRestore}>
					{i18n.t('ButtonClose')}
				</button>
			</div>
		{/if}

		<div class="toolbar">
			<button class="primary create" type="button" disabled={store.creating} onclick={openCreate}>
				<svg
					viewBox="0 0 24 24"
					width="20"
					height="20"
					fill="none"
					stroke="currentColor"
					stroke-width="1.8"
					stroke-linecap="round"
					aria-hidden="true"
					focusable="false"
				>
					<path d="M12 5v14M5 12h14" />
				</svg>
				{i18n.t('ButtonCreateBackup')}
			</button>
		</div>

		{#if store.status === 'idle' || store.status === 'loading'}
			<Loading variant="text" rows={5} label={i18n.t('App.Loading')} />
		{:else if store.status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('BackupsPageLoadError')}
				onRetry={() => store.load()}
			/>
		{:else if store.status === 'empty'}
			<Empty
				title={i18n.t('LabelBackupsUnavailable')}
				description={i18n.t('App.BackupsEmptyHelp')}
				headingLevel={2}
			/>
		{:else}
			<div class="table-wrap">
				<table aria-busy={store.creating}>
					<caption class="visually-hidden">{i18n.t('HeaderBackups')}</caption>
					<thead>
						<tr>
							<th scope="col" class="col-date">{i18n.t('LabelDate')}</th>
							<th scope="col" class="col-archive">{i18n.t('App.BackupsArchive')}</th>
							<th scope="col" class="col-version">{i18n.t('LabelVersion')}</th>
							<th scope="col" class="col-actions">
								<span class="visually-hidden">{i18n.t('App.BackupsActions')}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{#each store.backups as entry, index (backupIdentity(entry, index))}
							{@const created = formatBackupDate(entry.DateCreated, i18n.locale)}
							{@const name = label(entry)}
							<tr data-testid="backup-row">
								<td class="col-date" data-label={i18n.t('LabelDate')}>
									{#if created}
										<time datetime={entry.DateCreated}>{created}</time>
									{:else}
										—
									{/if}
								</td>
								<td class="col-archive" data-label={i18n.t('App.BackupsArchive')}>
									<code class="path" title={entry.Path}>{entry.Path}</code>
								</td>
								<td class="col-version" data-label={i18n.t('LabelVersion')}>
									{entry.ServerVersion || '—'}
								</td>
								<td class="col-actions" data-label={i18n.t('App.BackupsActions')}>
									<button
										class="icon"
										type="button"
										aria-label={i18n.t('App.BackupsDetailsFor', [name])}
										title={i18n.t('App.BackupsDetails')}
										onclick={() => openDetails(entry)}
									>
										<svg
											viewBox="0 0 24 24"
											width="20"
											height="20"
											fill="none"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											aria-hidden="true"
											focusable="false"
										>
											<path d="M12 11v6M12 7.5v.5M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0" />
										</svg>
									</button>
									<button
										class="icon restore"
										type="button"
										aria-label={i18n.t('App.BackupsRestoreFor', [name])}
										title={i18n.t('LabelRestore')}
										onclick={() => askRestore(entry)}
									>
										<svg
											viewBox="0 0 24 24"
											width="20"
											height="20"
											fill="none"
											stroke="currentColor"
											stroke-width="1.6"
											stroke-linecap="round"
											aria-hidden="true"
											focusable="false"
										>
											<path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" />
										</svg>
									</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</DashboardShell>

<BackupsDialog
	open={createOpen}
	title={i18n.t('ButtonCreateBackup')}
	busy={store.creating}
	onClose={closeCreate}
>
	<form
		id="backups-create-form"
		onsubmit={(event) => {
			event.preventDefault();
			submitCreate(event);
		}}
	>
		<p class="dialog-text">{i18n.t('MessageBackupDisclaimer')}</p>
		<div class="options">
			<label class="option">
				<input type="checkbox" name="Database" checked disabled />
				<span>{i18n.t('LabelDatabase')}</span>
			</label>
			<label class="option">
				<input type="checkbox" name="Metadata" bind:checked={metadata} />
				<span>{i18n.t('LabelMetadata')}</span>
			</label>
			<label class="option">
				<input type="checkbox" name="Subtitles" bind:checked={subtitles} />
				<span>{i18n.t('Subtitles')}</span>
			</label>
			<label class="option">
				<input type="checkbox" name="Trickplay" bind:checked={trickplay} />
				<span>{i18n.t('Trickplay')}</span>
			</label>
		</div>
	</form>

	{#snippet actions()}
		<button class="secondary" type="button" disabled={store.creating} onclick={closeCreate}>
			{i18n.t('ButtonCancel')}
		</button>
		<button class="primary" type="submit" form="backups-create-form">
			{i18n.t('Create')}
		</button>
	{/snippet}
</BackupsDialog>

<BackupsDialog
	open={store.creating}
	title={i18n.t('MessageBackupInProgress')}
	busy
	dismissible={false}
	onClose={() => undefined}
>
	<progress class="bar" aria-label={i18n.t('MessageBackupInProgress')}></progress>
</BackupsDialog>

<BackupsDialog
	open={details !== null}
	title={i18n.t('App.BackupsDetailsFor', [details ? label(details) : ''])}
	onClose={closeDetails}
>
	{#if details}
		<dl class="facts">
			<div>
				<dt>{i18n.t('LabelPath')}</dt>
				<dd class="path-line">
					<code class="path">{details.Path}</code>
					<button class="secondary small" type="button" onclick={copyPath}>
						{i18n.t('App.BackupsCopyPath')}
					</button>
				</dd>
			</div>
			<div>
				<dt>{i18n.t('LabelVersion')}</dt>
				<dd>{details.ServerVersion}</dd>
			</div>
		</dl>

		<div class="options">
			<label class="option">
				<input type="checkbox" checked disabled />
				<span>{i18n.t('LabelDatabase')}</span>
			</label>
			<label class="option">
				<input type="checkbox" checked={Boolean(details.Options?.Metadata)} disabled />
				<span>{i18n.t('LabelMetadata')}</span>
			</label>
			<label class="option">
				<input type="checkbox" checked={Boolean(details.Options?.Subtitles)} disabled />
				<span>{i18n.t('Subtitles')}</span>
			</label>
			<label class="option">
				<input type="checkbox" checked={Boolean(details.Options?.Trickplay)} disabled />
				<span>{i18n.t('Trickplay')}</span>
			</label>
		</div>

		{#if copied}
			<p class="copy-status" role="status">{i18n.t('Copied')}</p>
		{:else if copyError}
			<p class="field-error" role="alert">{i18n.t('App.BackupsCopyError')}</p>
		{/if}
	{/if}

	{#snippet actions()}
		<button class="primary" type="button" onclick={closeDetails}>
			{i18n.t('ButtonOk')}
		</button>
	{/snippet}
</BackupsDialog>

<BackupsDialog
	open={restoreBusy}
	title={i18n.t('MessageRestoreInProgress')}
	busy
	dismissible={false}
	onClose={() => undefined}
>
	<p class="dialog-text">{i18n.t('MessageWaitingForServer')}</p>
	<progress class="bar" aria-label={i18n.t('MessageRestoreInProgress')}></progress>
</BackupsDialog>

<ConfirmDialog
	open={confirmTasksOpen}
	title={i18n.t('HeaderBackupWarning')}
	message={i18n.t('LabelBackupWarning')}
	details={tasksSummary.map((name) => `- ${name}`).join('\n')}
	confirmLabel={i18n.t('Create')}
	onConfirm={confirmTasks}
	onCancel={cancelTasks}
/>

<ConfirmDialog
	open={restoreConfirmOpen}
	title={i18n.t('LabelRestore')}
	message={i18n.t('MessageRestoreDisclaimer')}
	confirmLabel={i18n.t('LabelRestore')}
	danger
	busy={store.restorePhase === 'starting'}
	onConfirm={confirmRestore}
	onCancel={cancelRestore}
/>

<style>
	.backups {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 100%;
		min-width: 0;
	}

	.help {
		max-width: 75ch;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.alert,
	.notice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-danger);
		font-size: var(--font-size-14);
	}

	.notice {
		border-color: var(--color-border);
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12);
	}

	button,
	input {
		font: inherit;
	}

	.toolbar button,
	.primary,
	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.secondary {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.small {
		min-height: auto;
		padding: var(--space-8) var(--space-12);
		font-weight: var(--font-weight-medium);
	}

	.toolbar button:hover:not(:disabled),
	.primary:hover:not(:disabled),
	.secondary:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	button:focus-visible,
	input:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.table-wrap {
		position: relative;
		width: 100%;
		max-width: 100%;
		min-width: 0;
		overflow-x: auto;
		box-sizing: border-box;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	table {
		width: 100%;
		min-width: 720px;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--font-size-14);
	}

	th,
	td {
		padding: var(--space-12);
		text-align: start;
		vertical-align: middle;
	}

	thead th {
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	tbody tr {
		border-bottom: 1px solid var(--color-border);
	}

	tbody tr:last-child {
		border-bottom: 0;
	}

	tbody tr:hover {
		background: var(--color-surface-raised);
	}

	/* Le chemin est l'information principale : la colonne archive prend tout
	   l'espace restant (`table-layout: fixed`), date et version n'ont que le
	   strict nécessaire. Un chemin exceptionnellement long reste lisible en
	   entier dans le dialogue de détails et via `title`. */
	.col-date {
		width: 160px;
	}

	.col-version {
		width: 100px;
	}

	.col-actions {
		width: 120px;
		text-align: end;
		white-space: nowrap;
	}

	td.col-date {
		font-variant-numeric: tabular-nums;
	}

	code.path {
		display: block;
		overflow: hidden;
		color: var(--color-text);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: var(--font-size-12);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.icon {
		display: inline-grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.icon + .icon {
		margin-inline-start: var(--space-4);
	}

	.icon:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.restore {
		color: var(--color-danger);
	}

	.restore:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.dialog-text {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.options {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: var(--space-16) 0 0;
	}

	.option {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
	}

	.option input {
		width: 18px;
		height: 18px;
		accent-color: var(--color-accent);
	}

	.bar {
		width: 100%;
		height: 8px;
		accent-color: var(--color-accent);
	}

	.facts {
		display: grid;
		gap: var(--space-12);
		margin: 0;
	}

	.facts div {
		display: grid;
		grid-template-columns: minmax(6rem, auto) minmax(0, 1fr);
		gap: var(--space-12);
		align-items: start;
	}

	dt {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	dd {
		margin: 0;
		min-width: 0;
		font-size: var(--font-size-14);
	}

	.path-line {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-8);
	}

	.path-line code.path {
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.copy-status {
		margin: var(--space-8) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.field-error {
		margin: var(--space-8) 0 0;
		color: var(--color-danger);
		font-size: var(--font-size-12);
	}

	@media (max-width: 639px) {
		/* Fiche de détail : le libellé passe au-dessus de la valeur pour laisser
		   toute la largeur au chemin d'archive. */
		.facts div {
			grid-template-columns: 1fr;
			gap: var(--space-4);
		}

		/* Même bascule que les clés et l'activité : cartes empilées, aucun
		   débordement horizontal, libellés conservés par `data-label`. */
		.table-wrap {
			overflow: visible;
			border: 0;
			background: none;
		}

		table {
			display: block;
			min-width: 0;
		}

		thead {
			display: none;
		}

		tbody {
			display: block;
		}

		tbody tr,
		tbody tr:last-child {
			display: flex;
			flex-direction: column;
			gap: var(--space-4);
			margin-bottom: var(--space-12);
			padding: var(--space-16);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md);
			background: var(--color-surface);
		}

		tbody tr:hover {
			background: var(--color-surface);
		}

		td {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr);
			gap: var(--space-8);
			padding: 0;
			overflow: visible;
			text-overflow: clip;
			white-space: normal;
		}

		td.col-date,
		td.col-archive,
		td.col-version,
		td.col-actions {
			width: auto;
		}

		td::before {
			content: attr(data-label);
			color: var(--color-text-muted);
			font-size: var(--font-size-12);
			font-weight: var(--font-weight-bold);
			letter-spacing: 0.04em;
			text-transform: uppercase;
		}

		td.col-actions {
			display: flex;
			justify-content: flex-end;
			padding-top: var(--space-8);
		}

		td.col-actions::before {
			content: none;
		}

		code.path {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.toolbar button {
			width: 100%;
		}
	}
</style>
