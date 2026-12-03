<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, VersionInfo } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import type { StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolvePluginsClient } from './client.js';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import { findPluginEntry, pluginStatusKey } from './model.js';
	import { PluginsStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined,
		store: storeProp = undefined,
		storage = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
		store?: PluginsStore;
		storage?: StorageLike | null;
	} = $props();

	// Un dépôt du projet est considéré comme fiable ; tout autre demande une
	// confirmation explicite (référence `TRUSTED_REPO_URL`).
	const TRUSTED_REPO_PREFIX = 'https://repo.jellyfin.org/';

	const i18n = getI18nStore();
	const session = getSessionStore();
	const pluginId = untrack(() => resolution.params.pluginId ?? '');

	const { store } = untrack(() => {
		const resolvedClient =
			clientProp !== undefined ? clientProp : resolvePluginsClient(session, storage);
		return { store: storeProp ?? new PluginsStore({ client: resolvedClient }) };
	});

	const entry = $derived(findPluginEntry(store.entries, pluginId));
	const pageName = $derived(resolution.rawQuery.get('name') ?? entry?.name ?? pluginId);

	let pendingInstall = $state<VersionInfo | undefined>(undefined);
	let installConfirmOpen = $state(false);
	let uninstallConfirmOpen = $state(false);
	let actionMessage = $state<string | null>(null);
	let actionIsError = $state(false);

	onMount(() => {
		void store.loadPlugins();
	});

	function isTrusted(version: VersionInfo | undefined): boolean {
		return !version?.repositoryUrl || version.repositoryUrl.startsWith(TRUSTED_REPO_PREFIX);
	}

	async function requestInstall(version?: VersionInfo): Promise<void> {
		if (!entry) return;
		const target = version ?? entry.latestVersion ?? entry.version;
		if (!target) return;

		if (!isTrusted(target)) {
			pendingInstall = target;
			installConfirmOpen = true;
			return;
		}

		await runInstall(target);
	}

	async function runInstall(version: VersionInfo | undefined): Promise<void> {
		if (!entry) return;
		actionMessage = null;
		const installed = await store.install(entry, version);
		actionIsError = !installed;
		actionMessage = installed ? i18n.t('MessagePluginInstalled') : i18n.t('MessagePluginInstallError');
		installConfirmOpen = false;
		pendingInstall = undefined;
	}

	async function confirmInstall(): Promise<void> {
		await runInstall(pendingInstall);
	}

	async function confirmUninstall(): Promise<void> {
		if (!entry) return;
		actionMessage = null;
		const removed = await store.uninstall(entry);
		uninstallConfirmOpen = false;
		actionIsError = !removed;
		actionMessage = removed ? i18n.t('MessagePluginInstalled') : i18n.t('PluginUninstallError');
	}

	async function toggleEnabled(enabled: boolean): Promise<void> {
		if (!entry) return;
		actionMessage = null;
		const changed = await store.setEnabled(entry, enabled);
		actionIsError = !changed;
		actionMessage = changed
			? null
			: i18n.t(enabled ? 'PluginEnableError' : 'PluginDisableError');
	}
</script>

<DashboardShell {resolution}>
	{#if store.pluginsStatus === 'loading' || store.pluginsStatus === 'idle'}
		<Loading label={i18n.t('TabPlugins')} variant="detail" />
	{:else if store.pluginsStatus === 'error'}
		<ErrorState
			error={store.pluginsError}
			title={i18n.t('PluginsLoadError')}
			onRetry={() => store.loadPlugins()}
		/>
	{:else if !entry}
		<section class="missing" aria-labelledby="plugin-missing-title">
			<h2 id="plugin-missing-title">{pageName}</h2>
			<p>{i18n.t('App.PluginNotFound')}</p>
			<a class="button" href="#/dashboard/plugins">{i18n.t('App.PluginBackToPlugins')}</a>
		</section>
	{:else}
		{#if store.restartRequired}
			<div class="state-banner" role="status">
				{i18n.t('App.PluginRestartRequired')}
			</div>
		{/if}

		{#if store.catalogStatus === 'error' && entry.canUninstall}
			<div class="alert" role="alert">{i18n.t('PluginLoadRepoError')}</div>
		{/if}

		{#if actionMessage}
			<div class:error={actionIsError} class="state-banner" role="status">
				{actionMessage}
			</div>
		{/if}

		<div class="layout">
			<div class="main">
				<h2>{entry.name}</h2>
				{#if entry.description}
					<p class="description">{entry.description}</p>
				{/if}

				<div class="actions">
					{#if !entry.isInstalled}
						<button
							class="button primary"
							type="button"
							disabled={store.busy}
							onclick={() => void requestInstall()}
						>
							{i18n.t('HeaderInstall')}
						</button>
					{:else if entry.updateAvailable}
						<button
							class="button primary"
							type="button"
							disabled={store.busy}
							onclick={() => void requestInstall(entry.latestVersion)}
						>
							{i18n.t('App.PluginUpdate')}
						</button>
					{/if}

					{#if entry.isInstalled && entry.canUninstall}
						<label class="switch">
							<input
								type="checkbox"
								role="switch"
								checked={entry.isEnabled}
								disabled={store.busy || entry.status === 'Restart'}
								onchange={(event) => void toggleEnabled(event.currentTarget.checked)}
							/>
							<span>{i18n.t('LabelEnablePlugin')}</span>
						</label>
					{/if}

					{#if entry.configurationPageName && entry.isInstalled}
						<a
							class="button"
							href={`#/configurationpage?name=${encodeURIComponent(entry.configurationPageName)}`}
						>
							{i18n.t('Settings')}
						</a>
					{/if}

					{#if entry.canUninstall}
						<button
							class="button danger"
							type="button"
							disabled={store.busy}
							onclick={() => (uninstallConfirmOpen = true)}
						>
							{i18n.t('ButtonUninstall')}
						</button>
					{/if}
				</div>

				{#if entry.versions.length > 0}
					<h3>{i18n.t('HeaderRevisionHistory')}</h3>
					<ul class="revisions">
						{#each entry.versions as version (version.version)}
							<li>
								<details>
									<summary>
										{i18n.t('App.PluginVersionLabel', [version.version ?? ''])}
										{#if version.version === entry.installedVersion}
											<span class="badge">{i18n.t('LabelInstalled')}</span>
										{/if}
									</summary>
									<p class="changelog">
										{version.changelog || i18n.t('LabelNoChangelog')}
									</p>
									{#if version.version !== entry.installedVersion}
										<button
											class="button"
											type="button"
											disabled={store.busy}
											onclick={() => void requestInstall(version)}
										>
											{i18n.t('HeaderInstall')}
										</button>
									{/if}
								</details>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<aside class="side" aria-label={i18n.t('TabPlugins')}>
				<dl class="facts">
					<div>
						<dt>{i18n.t('LabelStatus')}</dt>
						<dd>{i18n.t(pluginStatusKey(entry.status))}</dd>
					</div>
					<div>
						<dt>{i18n.t('LabelVersion')}</dt>
						<dd>{entry.installedVersion ?? entry.version?.version ?? i18n.t('Unknown')}</dd>
					</div>
					<div>
						<dt>{i18n.t('LabelDeveloper')}</dt>
						<dd>{entry.owner ?? i18n.t('Unknown')}</dd>
					</div>
					<div>
						<dt>{i18n.t('LabelRepository')}</dt>
						<dd>
							{#if entry.isInstalled && !entry.canUninstall}
								{i18n.t('LabelBundled')}
							{:else}
								{entry.version?.repositoryName ?? i18n.t('Unknown')}
							{/if}
						</dd>
					</div>
				</dl>
			</aside>
		</div>
	{/if}
</DashboardShell>

<ConfirmDialog
	open={installConfirmOpen}
	title={i18n.t('HeaderConfirmPluginInstallation')}
	message={i18n.t('MessagePluginInstallDisclaimer')}
	details={pendingInstall?.repositoryUrl
		? i18n.t('App.PluginInstallUntrusted', [pendingInstall.repositoryUrl])
		: undefined}
	confirmLabel={i18n.t('HeaderInstall')}
	busy={store.busy}
	onConfirm={confirmInstall}
	onCancel={() => {
		installConfirmOpen = false;
		pendingInstall = undefined;
	}}
/>

<ConfirmDialog
	open={uninstallConfirmOpen}
	title={i18n.t('HeaderUninstallPlugin')}
	message={i18n.t('UninstallPluginConfirmation', [entry?.name ?? pageName])}
	confirmLabel={i18n.t('ButtonUninstall')}
	busy={store.busy}
	danger
	onConfirm={confirmUninstall}
	onCancel={() => (uninstallConfirmOpen = false)}
/>

<style>
	.state-banner,
	.alert {
		margin: 0 0 var(--space-16);
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.alert,
	.state-banner.error {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.layout {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-24);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.description {
		max-width: 72ch;
		margin: var(--space-12) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12);
		margin-top: var(--space-24);
	}

	.button {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		cursor: pointer;
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button.danger {
		border-color: var(--color-danger);
		color: var(--color-danger);
	}

	.button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.switch {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
	}

	.switch input {
		width: var(--space-24);
		height: var(--space-24);
		accent-color: var(--color-accent);
	}

	h3 {
		margin: var(--space-32) 0 var(--space-12);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.revisions {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.revisions details {
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
	}

	.revisions summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.changelog {
		margin: var(--space-12) 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.badge {
		padding: var(--space-4) var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.facts {
		display: grid;
		gap: var(--space-12);
		margin: 0;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.facts div {
		display: grid;
		grid-template-columns: minmax(7rem, auto) 1fr;
		gap: var(--space-8);
		align-items: baseline;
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
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.missing {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-12);
		max-width: 62ch;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.missing p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	@media (min-width: 960px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
			align-items: start;
		}
	}

	@media (min-width: 1920px) {
		.button,
		.switch {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
