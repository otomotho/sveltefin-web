<script lang="ts">
	import type { SystemInfo } from '#lib/api/index.js';
	import ConfirmDialog from '#lib/dashboard/plugins/ConfirmDialog.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import Widget from './Widget.svelte';

	let {
		status,
		info = null,
		scanning = false,
		canScan = false,
		busy = false,
		actionError = null,
		notice = null,
		onScanLibraries,
		onRestart,
		onShutdown
	}: {
		status: 'idle' | 'loading' | 'ready' | 'error';
		info?: SystemInfo | null;
		scanning?: boolean;
		canScan?: boolean;
		busy?: boolean;
		actionError?: string | null;
		notice?: string | null;
		onScanLibraries: () => void | Promise<void>;
		onRestart: () => void | Promise<void>;
		onShutdown: () => void | Promise<void>;
	} = $props();

	const i18n = getI18nStore();

	let restartOpen = $state(false);
	let shutdownOpen = $state(false);

	const rows = $derived([
		{ id: 'name', labelKey: 'LabelServerName', value: info?.ServerName },
		{ id: 'version', labelKey: 'LabelServerVersion', value: info?.Version },
		{ id: 'system', labelKey: 'App.DashboardSystem', value: info?.OperatingSystem },
		{ id: 'address', labelKey: 'App.DashboardAddress', value: info?.LocalAddress }
	]);

	async function confirmRestart(): Promise<void> {
		await onRestart();
		restartOpen = false;
	}

	async function confirmShutdown(): Promise<void> {
		await onShutdown();
		shutdownOpen = false;
	}
</script>

<Widget title={i18n.t('TabServer')} href="#/dashboard/settings" testId="server-info-widget">
	<ConfirmDialog
		open={restartOpen}
		title={i18n.t('Restart')}
		message={i18n.t('MessageConfirmRestart')}
		confirmLabel={i18n.t('Restart')}
		danger
		busy={busy}
		onConfirm={confirmRestart}
		onCancel={() => (restartOpen = false)}
	/>
	<ConfirmDialog
		open={shutdownOpen}
		title={i18n.t('ButtonShutdown')}
		message={i18n.t('App.DashboardConfirmShutdown')}
		confirmLabel={i18n.t('ButtonShutdown')}
		danger
		busy={busy}
		onConfirm={confirmShutdown}
		onCancel={() => (shutdownOpen = false)}
	/>

	<div class="card">
		{#if status === 'error'}
			<p class="section-error" role="alert">
				{i18n.t('App.DashboardInfoError')}
			</p>
		{:else}
			<dl class="facts" aria-busy={status === 'loading'}>
				{#each rows as row (row.id)}
					<div>
						<dt>{i18n.t(row.labelKey)}</dt>
						<dd>
							{#if status === 'loading'}
								<span class="skeleton" aria-hidden="true"></span>
							{:else}
								{row.value?.trim() || '—'}
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		{/if}
	</div>

	{#if actionError}
		<p class="banner error" role="alert">{actionError}</p>
	{:else if notice}
		<p class="banner" role="status">{notice}</p>
	{/if}

	<div class="actions">
		<button
			type="button"
			class="action"
			disabled={busy || scanning || !canScan}
			aria-busy={scanning}
			onclick={() => void onScanLibraries()}
		>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<path d="M20 11a8 8 0 1 0-2.3 5.7" />
				<path d="M20 4v7h-7" />
			</svg>
			<span>{i18n.t('ButtonScanAllLibraries')}</span>
		</button>

		<button
			type="button"
			class="action danger"
			disabled={busy}
			onclick={() => (restartOpen = true)}
		>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<path d="M3 12a9 9 0 1 0 3-6.7" />
				<path d="M3 4v6h6" />
			</svg>
			<span>{i18n.t('Restart')}</span>
		</button>

		<button
			type="button"
			class="action danger"
			disabled={busy}
			onclick={() => (shutdownOpen = true)}
		>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<path d="M12 3v9" />
				<path d="M6.4 6.4a8 8 0 1 0 11.2 0" />
			</svg>
			<span>{i18n.t('ButtonShutdown')}</span>
		</button>
	</div>
</Widget>

<style>
	.card {
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.facts {
		display: grid;
		gap: var(--space-12);
		margin: 0;
	}

	.facts div {
		display: grid;
		grid-template-columns: minmax(9rem, max-content) minmax(0, 1fr);
		gap: var(--space-12);
		align-items: baseline;
	}

	dt {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		overflow-wrap: normal;
		text-transform: uppercase;
	}

	dd {
		margin: 0;
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.skeleton {
		display: block;
		width: min(12rem, 100%);
		height: 1em;
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
	}

	.section-error {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.banner {
		margin: 0;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.banner.error {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.action:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.action.danger {
		color: var(--color-danger);
	}

	.action.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
	}

	.action:disabled {
		opacity: 0.6;
		cursor: default;
	}

	@media (max-width: 479px) {
		.action {
			flex: 1 1 100%;
		}
	}

	@media (min-width: 1920px) {
		dd,
		.action,
		.section-error,
		.banner {
			font-size: var(--font-size-16);
		}

		.action {
			min-height: var(--control-tv);
		}
	}
</style>
