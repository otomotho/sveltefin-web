<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence */
	import { onDestroy, onMount, untrack } from 'svelte';

	import type {
		JellyfinApiClient,
		ListingsProviderInfo,
		TunerHostInfo
	} from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import ConfirmDialog from '#lib/dashboard/plugins/ConfirmDialog.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import ChannelMapperDialog from './ChannelMapperDialog.svelte';
	import {
		providerConfigurationHref,
		providerSecondary,
		providerTypeName,
		tunerTypeName
	} from './model.js';
	import { createLiveTvAdminStore } from './store.svelte.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolveActiveClient(clientProp));
	const store = untrack(() =>
		createLiveTvAdminStore({ client: client ?? null })
	);

	let pendingTuner = $state<TunerHostInfo | null>(null);
	let pendingProvider = $state<ListingsProviderInfo | null>(null);
	let mapperProvider = $state<ListingsProviderInfo | null>(null);
	let deleting = $state(false);

	const refreshTask = $derived(store.refreshTask);
	const running = $derived(refreshTask?.State === 'Running');
	const progress = $derived(
		Math.min(100, Math.max(0, Math.round(refreshTask?.CurrentProgressPercentage ?? 0)))
	);
	const mutationMessage = $derived(
		store.mutationError === 'tuner'
			? i18n.t('App.LiveTvAdminTunerDeleteFailed')
			: store.mutationError === 'provider'
				? i18n.t('App.LiveTvAdminProviderDeleteFailed')
				: store.mutationError === 'refresh'
					? i18n.t('App.LiveTvAdminGuideRefreshFailed')
					: null
	);

	onMount(() => {
		void store.load();
	});

	onDestroy(() => store.destroy());

	function tunerName(tuner: TunerHostInfo): string {
		return tuner.FriendlyName?.trim() || tunerTypeName(tuner.Type);
	}

	function providerName(provider: ListingsProviderInfo): string {
		return providerTypeName(provider.Type);
	}

	function editHref(tuner: TunerHostInfo): string {
		return tuner.Id
			? `#/dashboard/livetv/tuner?id=${encodeURIComponent(tuner.Id)}`
			: '#/dashboard/livetv/tuner';
	}

	async function confirmTunerDelete(): Promise<void> {
		const tuner = pendingTuner;
		if (!tuner?.Id) return;

		deleting = true;
		await store.deleteTuner(tuner.Id);
		deleting = false;
		pendingTuner = null;
	}

	async function confirmProviderDelete(): Promise<void> {
		const provider = pendingProvider;
		if (!provider?.Id) return;

		deleting = true;
		await store.deleteProvider(provider.Id);
		deleting = false;
		pendingProvider = null;
	}
</script>

<DashboardShell {resolution}>
	<div class="livetv" data-testid="livetv-admin-page" data-route-id={resolution.route.id}>
		{#if store.status === 'idle' || store.status === 'loading'}
			<Loading variant="cards" cards={4} label={i18n.t('App.Loading')} />
		{:else if store.status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('App.LiveTvAdminLoadError')}
				onRetry={() => store.load()}
			/>
		{:else}
			{#if mutationMessage}
				<p class="alert" role="alert">{mutationMessage}</p>
			{/if}

			<section class="section" aria-labelledby="livetv-tuners">
				<div class="section-head">
					<h2 id="livetv-tuners">{i18n.t('HeaderTunerDevices')}</h2>
					<a class="button primary" href="#/dashboard/livetv/tuner">
						{i18n.t('ButtonAddTunerDevice')}
					</a>
				</div>

				{#if store.tuners.length === 0}
					<Empty
						title={i18n.t('App.LiveTvAdminNoTuners')}
						description={i18n.t('App.LiveTvAdminNoTunersHelp')}
						headingLevel={3}
					/>
				{:else}
					<ul class="tuner-grid">
						{#each store.tuners as tuner, index (tuner.Id ?? index)}
							{@const name = tunerName(tuner)}
							<li class="tuner-card">
								<div class="tuner-heading">
									<h3>{name}</h3>
									<p class="tuner-type">{tunerTypeName(tuner.Type)}</p>
								</div>
								{#if tuner.Url}
									<p class="tuner-url" title={tuner.Url}>{tuner.Url}</p>
								{/if}
								<div class="card-actions">
									<a class="button" href={editHref(tuner)} aria-label={i18n.t('App.LiveTvAdminEditTuner', [name])}>
										{i18n.t('Edit')}
									</a>
									<button
										class="button danger"
										type="button"
										aria-label={i18n.t('App.LiveTvAdminDeleteTuner', [name])}
										onclick={() => (pendingTuner = tuner)}
									>
										{i18n.t('Delete')}
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="section" aria-labelledby="livetv-providers">
				<div class="section-head">
					<h2 id="livetv-providers">{i18n.t('HeaderGuideProviders')}</h2>

					<div class="provider-actions">
						<details class="add-menu">
							<summary class="button">{i18n.t('ButtonAddProvider')}</summary>
							<ul class="menu">
								<li>
									<a href="#/dashboard/livetv/guide?type=schedulesdirect">
										{providerTypeName('schedulesdirect')}
									</a>
								</li>
								<li>
									<a href="#/dashboard/livetv/guide?type=xmltv">
										{providerTypeName('xmltv')}
									</a>
								</li>
							</ul>
						</details>

						<button
							class="button"
							type="button"
							disabled={running || store.refreshing}
							onclick={() => void store.refreshGuide()}
						>
							{i18n.t('ButtonRefreshGuideData')}
						</button>
					</div>
				</div>

				<p class="help">{i18n.t('App.LiveTvAdminProviderHelp')}</p>

				{#if running}
					<div class="progress">
						<div
							class="progress-track"
							role="progressbar"
							aria-valuemin="0"
							aria-valuemax="100"
							aria-valuenow={progress}
							aria-valuetext={i18n.t('App.LiveTvAdminProgress', [String(progress)])}
						>
							<span class="progress-fill" style:width={`${progress}%`}></span>
						</div>
						<p class="progress-label">{i18n.t('App.LiveTvAdminProgress', [String(progress)])}</p>
					</div>
				{/if}

				{#if store.providers.length === 0}
					<p class="empty-note">{i18n.t('App.LiveTvAdminNoProviders')}</p>
				{:else}
					<ul class="provider-list">
						{#each store.providers as provider, index (provider.Id ?? index)}
							{@const name = providerName(provider)}
							{@const href = providerConfigurationHref(provider.Type, provider.Id)}
							{@const secondary = providerSecondary(provider)}
							<li class="provider-row">
								<div class="provider-main">
									{#if href}
										<a class="provider-link" {href}>
											<span class="provider-name">{name}</span>
											{#if secondary}
												<span class="provider-secondary" title={secondary}>{secondary}</span>
											{/if}
										</a>
									{:else}
										<span class="provider-name">{name}</span>
									{/if}
								</div>
								<div class="provider-row-actions">
									<button
										class="button"
										type="button"
										disabled={!provider.Id}
										aria-label={i18n.t('App.LiveTvAdminMapProvider', [name])}
										onclick={() => (mapperProvider = provider)}
									>
										{i18n.t('MapChannels')}
									</button>
									<button
										class="button danger"
										type="button"
										disabled={!provider.Id}
										aria-label={i18n.t('App.LiveTvAdminDeleteProvider', [name])}
										onclick={() => (pendingProvider = provider)}
									>
										{i18n.t('Delete')}
									</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
	</div>
</DashboardShell>

<ConfirmDialog
	open={pendingTuner !== null}
	title={i18n.t('HeaderDeleteDevice')}
	message={i18n.t('MessageConfirmDeleteTunerDevice')}
	confirmLabel={i18n.t('Delete')}
	danger
	busy={deleting}
	onConfirm={confirmTunerDelete}
	onCancel={() => (pendingTuner = null)}
/>

<ConfirmDialog
	open={pendingProvider !== null}
	title={i18n.t('HeaderDeleteProvider')}
	message={i18n.t('MessageConfirmDeleteGuideProvider')}
	confirmLabel={i18n.t('Delete')}
	danger
	busy={deleting}
	onConfirm={confirmProviderDelete}
	onCancel={() => (pendingProvider = null)}
/>

{#if mapperProvider?.Id && client}
	<ChannelMapperDialog
		providerId={mapperProvider.Id}
		providerName={providerName(mapperProvider)}
		{client}
		onClose={() => (mapperProvider = null)}
	/>
{/if}

<style>
	.livetv {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
		width: 100%;
	}

	.section {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
	}

	.section-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.alert {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft);
		font-size: var(--font-size-14);
	}

	.tuner-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tuner-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.tuner-heading {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	h3 {
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		overflow-wrap: anywhere;
	}

	.tuner-type {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.tuner-url {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.card-actions,
	.provider-row-actions,
	.provider-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
	}

	.card-actions {
		margin-top: auto;
		padding-top: var(--space-8);
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		text-decoration: none;
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
		color: var(--color-text);
	}

	.button:focus-visible,
	summary:focus-visible,
	.provider-link:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.add-menu {
		position: relative;
	}

	.add-menu > summary {
		list-style: none;
	}

	.add-menu > summary::-webkit-details-marker {
		display: none;
	}

	.menu {
		position: absolute;
		top: calc(100% + var(--space-4));
		left: 0;
		z-index: 5;
		display: flex;
		flex-direction: column;
		min-width: 12rem;
		margin: 0;
		padding: var(--space-4);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		list-style: none;
	}

	.menu a {
		display: flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border-radius: var(--radius-sm);
		color: var(--color-text);
		font-size: var(--font-size-14);
		text-decoration: none;
	}

	.menu a:hover {
		background: var(--color-accent-soft);
	}

	.empty-note {
		margin: 0;
		padding: var(--space-16);
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-md);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.provider-list {
		display: flex;
		flex-direction: column;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		list-style: none;
	}

	.provider-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		padding: var(--space-16);
	}

	.provider-row + .provider-row {
		border-top: 1px solid var(--color-border);
	}

	.provider-main {
		min-width: 0;
		flex: 1 1 14rem;
	}

	.provider-link {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		color: var(--color-text);
		text-decoration: none;
	}

	.provider-link:hover .provider-name {
		text-decoration: underline;
	}

	.provider-name {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.provider-secondary {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.progress {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.progress-track {
		width: 100%;
		height: var(--space-8);
		overflow: hidden;
		border-radius: var(--radius-sm);
		background: var(--color-border);
	}

	.progress-fill {
		display: block;
		height: 100%;
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		transition: width 160ms ease;
	}

	.progress-label {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	@media (min-width: 640px) {
		.tuner-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1024px) {
		.tuner-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.progress-fill {
			transition: none;
		}
	}

	@media (min-width: 1920px) {
		.button,
		.menu a {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
