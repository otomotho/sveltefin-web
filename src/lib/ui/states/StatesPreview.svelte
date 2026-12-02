<script lang="ts">
	import { onDestroy, onMount } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';

	import Empty from './Empty.svelte';
	import ErrorState from './ErrorState.svelte';
	import Loading from './Loading.svelte';
	import { NetworkStatus } from './network.svelte.js';
	import { ReconnectRetry } from './reconnect.svelte.js';

	let { scenario }: { scenario: string | null } = $props();

	const i18n = getI18nStore();

	function explode(): never {
		throw new Error('demonstration boundary failure');
	}

	const network = new NetworkStatus();
	let loads = $state(0);
	let boom = $state(false);
	let stopNetwork: () => void = () => {};

	const reconnect = new ReconnectRetry({
		network,
		idempotent: true,
		run: async () => {
			await Promise.resolve();
			loads += 1;
		}
	});

	onMount(() => {
		stopNetwork = network.start();
	});

	onDestroy(() => {
		reconnect.dispose();
		stopNetwork();
	});

	const result = $derived(
		reconnect.status === 'queued'
			? i18n.t('App.StatesQueued')
			: reconnect.status === 'needs-confirmation'
				? i18n.t('App.StatesReconnectHint')
				: i18n.t('App.StatesLoaded', [loads])
	);
</script>

{#if scenario === 'throw' || boom}
	{explode()}
{:else if scenario === 'loading'}
	<div class="page">
		<h1>{i18n.t('App.StatesTitle')}</h1>
		<div class="state-slot">
			<Loading label={i18n.t('App.StatesLoading')} variant="cards" cards={6} />
		</div>
	</div>
{:else if scenario === 'empty'}
	<div class="page">
		<h1>{i18n.t('App.StatesTitle')}</h1>
		<div class="state-slot">
			<Empty
				title={i18n.t('App.EmptyTitle')}
				description={i18n.t('App.StatesEmptyHelp')}
				actionLabel={i18n.t('App.StatesBrowse')}
				onAction={() => {}}
				headingLevel={2}
			/>
		</div>
	</div>
{:else}
	<div class="page">
		<header class="intro">
			<h1>{i18n.t('App.StatesTitle')}</h1>
			<p class="lede">{i18n.t('App.StatesLede')}</p>
		</header>

		<section class="showcase" aria-labelledby="states-loading">
			<h2 id="states-loading">{i18n.t('App.StatesLoading')}</h2>
			<Loading label={i18n.t('App.StatesLoading')} variant="cards" cards={3} />
		</section>

		<section class="showcase" aria-labelledby="states-empty">
			<h2 id="states-empty">{i18n.t('App.StatesEmpty')}</h2>
			<Empty
				title={i18n.t('App.EmptyTitle')}
				description={i18n.t('App.StatesEmptyHelp')}
				actionLabel={i18n.t('App.StatesBrowse')}
				onAction={() => {}}
				headingLevel={3}
			/>
		</section>

		<section class="showcase" aria-labelledby="states-error">
			<h2 id="states-error">{i18n.t('App.StatesError')}</h2>
			<ErrorState error={{ kind: 'network' }} headingLevel={3} onRetry={() => {}} />
		</section>

		<section class="showcase" aria-labelledby="states-offline">
			<h2 id="states-offline">{i18n.t('App.StatesOffline')}</h2>
			<p class="lede">{i18n.t('App.OfflineHelp')}</p>
		</section>

		<section class="showcase actions" aria-labelledby="states-actions">
			<h2 id="states-actions">{i18n.t('App.StatesActions')}</h2>
			<div class="row">
				<button class="button button-danger" type="button" onclick={() => (boom = true)}>
					{i18n.t('App.StatesThrow')}
				</button>
				<button class="button" type="button" onclick={() => void reconnect.execute()}>
					{i18n.t('App.StatesRetryAction')}
				</button>
				<span class="result" data-testid="states-action-result" role="status" aria-live="polite">
					{result}
				</span>
			</div>
		</section>
	</div>
{/if}

<style>
	.page {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
	}

	.lede {
		max-width: 62ch;
		margin: var(--space-12) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	.intro {
		margin-bottom: var(--space-24);
	}

	.state-slot {
		margin-top: var(--space-24);
	}

	.showcase {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		padding-top: var(--space-24);
		border-top: 1px solid var(--color-border);
	}

	.showcase h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.actions {
		margin-top: var(--space-24);
		padding-bottom: var(--space-24);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12);
		margin-top: var(--space-16);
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
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button-danger {
		border-color: var(--color-accent);
		color: var(--color-text);
	}

	.result {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.page {
			padding-top: var(--space-64);
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
