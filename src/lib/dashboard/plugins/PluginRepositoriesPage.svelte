<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- URLs de dépôts externes et liens hash du routeur (#60) */
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, RepositoryInfo } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolvePluginsClient } from './client.js';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import { isValidRepositoryUrl } from './model.js';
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

	const i18n = getI18nStore();
	const session = getSessionStore();

	const { store } = untrack(() => {
		const resolvedClient =
			clientProp !== undefined ? clientProp : resolvePluginsClient(session, storage);
		return { store: storeProp ?? new PluginsStore({ client: resolvedClient }) };
	});

	let formOpen = $state(false);
	let name = $state('');
	let url = $state('');
	let formError = $state<string | null>(null);
	let repoToDelete = $state<RepositoryInfo | null>(null);

	onMount(() => {
		void store.loadRepositories();
	});

	function openForm(): void {
		formOpen = true;
		formError = null;
	}

	function closeForm(): void {
		formOpen = false;
		formError = null;
		name = '';
		url = '';
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		formError = null;

		const result = await store.addRepository(name, url);
		if (result === 'ok') {
			closeForm();
			return;
		}

		formError = i18n.t(
			result === 'missing-name'
				? 'App.PluginRepositoryNameRequired'
				: result === 'duplicate'
					? 'App.PluginRepositoryDuplicate'
					: result === 'invalid'
						? 'App.PluginRepositoryInvalidUrl'
						: 'App.PluginRepositoriesLoadError'
		);
	}

	async function confirmDelete(): Promise<void> {
		const repository = repoToDelete;
		repoToDelete = null;
		if (!repository?.Url) return;
		await store.removeRepository(repository.Url);
	}
</script>

<DashboardShell {resolution}>
	<div class="toolbar">
		<button class="button primary" type="button" onclick={openForm}>
			{i18n.t('HeaderNewRepository')}
		</button>
	</div>

	{#if formOpen}
		<form class="repository-form" onsubmit={(event) => void onSubmit(event)}>
			<div class="field">
				<label for="repository-name">{i18n.t('LabelRepositoryName')}</label>
				<p class="help">{i18n.t('LabelRepositoryNameHelp')}</p>
				<input
					id="repository-name"
					name="name"
					type="text"
					aria-required="true"
					bind:value={name}
				/>
			</div>

			<div class="field">
				<label for="repository-url">{i18n.t('LabelRepositoryUrl')}</label>
				<p class="help">{i18n.t('LabelRepositoryUrlHelp')}</p>
				<input
					id="repository-url"
					name="url"
					type="text"
					inputmode="url"
					aria-required="true"
					bind:value={url}
				/>
			</div>

			{#if formError}
				<p class="field-error" role="alert">{formError}</p>
			{/if}

			<div class="form-actions">
				<button class="button" type="button" onclick={closeForm}>
					{i18n.t('ButtonCancel')}
				</button>
				<button class="button primary" type="submit" disabled={store.busy}>
					{i18n.t('Add')}
				</button>
			</div>
		</form>
	{/if}

	{#if store.repositoriesStatus === 'loading' || store.repositoriesStatus === 'idle'}
		<Loading label={i18n.t('TabRepositories')} />
	{:else if store.repositoriesStatus === 'error'}
		<ErrorState
			error={store.repositoriesError}
			title={i18n.t('RepositoriesPageLoadError')}
			onRetry={() => store.loadRepositories()}
		/>
	{:else if store.repositories.length === 0}
		<Empty
			title={i18n.t('MessageNoRepositories')}
			description={i18n.t('MessageAddRepository')}
			actionLabel={i18n.t('HeaderNewRepository')}
			onAction={openForm}
		/>
	{:else}
		<ul class="repository-list" data-testid="repositories-list">
			{#each store.repositories as repository (repository.Url)}
				<li class="repository">
					<div class="repository-main">
						<span class="repository-name">{repository.Name ?? i18n.t('Unknown')}</span>
						{#if repository.Url}
							{#if isValidRepositoryUrl(repository.Url)}
								<a
									class="repository-url"
									href={repository.Url}
									target="_blank"
									rel="noopener noreferrer"
								>
									{repository.Url}
								</a>
							{:else}
								<span class="repository-url">{repository.Url}</span>
							{/if}
						{/if}
					</div>
					<button
						class="button danger"
						type="button"
						aria-label={`${i18n.t('Delete')} ${repository.Name ?? ''}`}
						disabled={store.busy}
						onclick={() => (repoToDelete = repository)}
					>
						{i18n.t('Delete')}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</DashboardShell>

<ConfirmDialog
	open={repoToDelete !== null}
	title={i18n.t('ConfirmDeleteRepository')}
	message={i18n.t('DeleteRepositoryConfirmation')}
	confirmLabel={i18n.t('Delete')}
	busy={store.busy}
	danger
	onConfirm={confirmDelete}
	onCancel={() => (repoToDelete = null)}
/>

<style>
	.toolbar {
		display: flex;
		justify-content: flex-start;
		margin-bottom: var(--space-16);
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
		font: inherit;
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

	.repository-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		max-width: 560px;
		margin-bottom: var(--space-24);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.field label {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		line-height: var(--line-height-body);
	}

	.field input {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	.field-error {
		margin: 0;
		color: var(--color-danger);
		font-size: var(--font-size-14);
	}

	.form-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		justify-content: flex-end;
	}

	.repository-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.repository {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-16);
		justify-content: space-between;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.repository-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	.repository-name {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		overflow-wrap: anywhere;
	}

	.repository-url {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.repository-url:hover {
		color: var(--color-text);
	}

	@media (min-width: 1920px) {
		.button,
		.field input {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
