<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { ServerPath } from '../model.js';
	import Widget from './Widget.svelte';

	let {
		status,
		paths = []
	}: {
		status: 'idle' | 'loading' | 'ready' | 'error';
		paths?: readonly ServerPath[];
	} = $props();

	const i18n = getI18nStore();

	function usage(path: ServerPath): string | null {
		if (path.usedSpace === undefined || path.freeSpace === undefined) return null;
		return `${i18n.formatSize(path.usedSpace)} / ${i18n.formatSize(
			path.usedSpace + path.freeSpace
		)}`;
	}
</script>

<Widget title={i18n.t('HeaderPaths')} href="#/dashboard/settings" testId="server-path-widget">
	<div class="card">
		{#if status === 'error'}
			<p class="message" role="alert">{i18n.t('App.DashboardPathsError')}</p>
		{:else if status === 'loading'}
			<ul class="list" aria-busy="true" aria-label={i18n.t('HeaderPaths')}>
				{#each [1, 2, 3, 4] as row (row)}
					<li class="skeleton-row" aria-hidden="true">
						<span class="skeleton label"></span>
						<span class="skeleton path"></span>
					</li>
				{/each}
			</ul>
		{:else if paths.length === 0}
			<p class="message">{i18n.t('App.DashboardPathsEmpty')}</p>
		{:else}
			<ul class="list">
				{#each paths as entry (entry.id)}
					<li>
						<div class="head">
							<span class="label">{i18n.t(entry.labelKey)}</span>
							{#if entry.usedPercent !== null}
								<span class="usage">{usage(entry)}</span>
							{/if}
						</div>
						<code class="path">{entry.path}</code>
						{#if entry.usedPercent !== null}
							<progress
								max="100"
								value={entry.usedPercent}
								aria-label={i18n.t('App.DashboardPathUsage', [i18n.t(entry.labelKey)])}
							></progress>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</Widget>

<style>
	.card {
		padding: var(--space-8) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.list {
		display: grid;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.list li {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-8) 0;
		border-bottom: 1px solid var(--color-border);
	}

	.list li:last-child {
		border-bottom: 0;
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-12);
	}

	.label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.usage {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.path {
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	progress {
		width: 100%;
		height: var(--space-4);
		accent-color: var(--color-accent);
	}

	.message {
		margin: 0;
		padding: var(--space-12) 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.skeleton-row {
		display: grid;
		gap: var(--space-8);
		padding: var(--space-8) 0;
		border-bottom: 1px solid var(--color-border);
	}

	.skeleton {
		display: block;
		height: 0.9em;
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
	}

	.skeleton.label {
		width: 5rem;
	}

	.skeleton.path {
		width: 70%;
	}

	@media (min-width: 1920px) {
		.path,
		.message {
			font-size: var(--font-size-16);
		}
	}
</style>
