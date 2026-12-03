<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveLogsClient } from './client.js';
	import LogContent from './LogContent.svelte';
	import { createLogFileStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const fileName = untrack(() =>
		resolution.kind === 'route' ? String(resolution.params.file ?? '') : ''
	);
	const store = untrack(() => {
		const resolvedClient = clientProp !== undefined ? clientProp : resolveLogsClient();
		return createLogFileStore({ client: resolvedClient, name: fileName });
	});

	let downloading = $state(false);
	let downloadError = $state<unknown>(null);

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	async function download(): Promise<void> {
		if (downloading) return;

		downloading = true;
		downloadError = null;
		try {
			const bytes = await store.download();
			const blob = new Blob([bytes], { type: 'text/plain; charset=utf-8' });
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = fileName;
			anchor.click();
			URL.revokeObjectURL(url);
		} catch (caught) {
			downloadError = caught;
		} finally {
			downloading = false;
		}
	}
</script>

<DashboardShell {resolution}>
	{#if store.status === 'idle' || store.status === 'loading'}
		<Loading variant="detail" label={i18n.t('App.Loading')} />
	{:else if store.status === 'error'}
		<ErrorState
			error={store.error}
			message={i18n.t('App.AdminLogLoadFailure')}
			headingLevel={2}
			onRetry={() => store.load()}
		/>
	{:else}
		<section class="file" data-testid="log-file-page">
			<header class="file-head">
				<h2 class="file-name">{fileName}</h2>
				<button
					type="button"
					class="download"
					disabled={downloading}
					onclick={() => void download()}
				>
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
						<path
							d="M12 3v11m0 0 4-4m-4 4-4-4M5 19h14"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					<span>{i18n.t('App.AdminLogDownload')}</span>
				</button>
			</header>

			{#if downloadError}
				<p class="action-error" role="alert">{i18n.t('App.AdminLogDownloadFailed')}</p>
			{/if}

			{#if store.content.length === 0}
				<Empty title={i18n.t('App.AdminLogEmptyContent')} headingLevel={3} />
			{:else}
				<LogContent content={store.content} />
			{/if}
		</section>
	{/if}
</DashboardShell>

<style>
	.file {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		min-width: 0;
	}

	.file-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.file-name {
		min-width: 0;
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
		overflow-wrap: anywhere;
	}

	.download {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		flex: none;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.download:hover {
		border-color: var(--color-accent-text);
		background: var(--color-accent-text);
	}

	.download:disabled {
		opacity: 0.6;
		cursor: progress;
	}

	.download:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.action-error {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}
</style>
