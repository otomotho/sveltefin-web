<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { LiveSessionsStore } from '../sessions.svelte.js';
	import DeviceCard from './DeviceCard.svelte';
	import Widget from './Widget.svelte';

	let { store }: { store: LiveSessionsStore } = $props();

	const i18n = getI18nStore();
</script>

<Widget title={i18n.t('HeaderDevices')} href="#/dashboard/devices" testId="devices-widget">
	{#if store.status === 'idle' || store.status === 'loading'}
		<div class="grid" aria-busy="true">
			{#each [1, 2] as card (card)}
				<div class="skeleton-card" aria-hidden="true">
					<span class="skeleton title"></span>
					<span class="skeleton line"></span>
					<span class="skeleton line short"></span>
				</div>
			{/each}
		</div>
	{:else if store.status === 'error'}
		<div class="empty" role="alert">
			<p>{i18n.t('App.DashboardSessionsError')}</p>
			<button type="button" class="retry" onclick={() => void store.load()}>
				{i18n.t('Retry')}
			</button>
		</div>
	{:else if store.status === 'empty'}
		<p class="empty" data-testid="devices-empty">{i18n.t('App.DashboardNoSessions')}</p>
	{:else}
		{#if store.actionError}
			<p class="banner" role="alert">{i18n.t('App.DashboardActionError')}</p>
		{/if}

		<ul class="grid">
			{#each store.sessions as session (session.id)}
				<li>
					<DeviceCard
						{session}
						busy={store.busyId === session.id}
						onSendMessage={(text) => store.sendMessage(session.id, text)}
						onStop={() => store.stopSession(session.id)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</Widget>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
		gap: var(--space-12);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.skeleton-card {
		display: grid;
		gap: var(--space-12);
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		min-height: 168px;
	}

	.skeleton {
		display: block;
		height: 0.9em;
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
	}

	.skeleton.title {
		width: 55%;
		height: 1.1em;
	}

	.skeleton.line {
		width: 80%;
	}

	.skeleton.short {
		width: 40%;
	}

	.empty {
		margin: 0;
		padding: var(--space-16);
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-md);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.empty p {
		margin: 0 0 var(--space-8);
	}

	.retry {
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

	.retry:hover {
		border-color: var(--color-accent);
	}

	.banner {
		margin: 0 0 var(--space-12);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		font-size: var(--font-size-14);
	}

	@media (min-width: 1920px) {
		.empty {
			font-size: var(--font-size-16);
		}

		.retry {
			min-height: var(--control-tv);
		}
	}
</style>
