<script lang="ts">
	import { onMount, tick } from 'svelte';

	import type {
		ChannelMappingOptionsDto,
		JellyfinApiClient,
		TunerChannelMapping
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { trapTabKey } from '#lib/layout/focus-trap.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	let {
		providerId,
		providerName,
		client,
		onClose
	}: {
		providerId: string;
		providerName: string;
		client: JellyfinApiClient;
		onClose: () => void;
	} = $props();

	const i18n = getI18nStore();

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let options = $state.raw<ChannelMappingOptionsDto | null>(null);
	let saveError = $state(false);
	let savingId = $state<string | null>(null);
	let panel = $state<HTMLDivElement | null>(null);

	onMount(() => {
		void load();
		void tick().then(() => panel?.focus());
	});

	async function load(): Promise<void> {
		status = 'loading';
		saveError = false;
		try {
			options = await client.getChannelMappingOptions(providerId);
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function map(channel: TunerChannelMapping, providerChannelId: string): Promise<void> {
		const current = options;
		if (!current || !channel.Id || !providerChannelId) return;

		saveError = false;
		savingId = channel.Id;
		try {
			const mapping = await client.setChannelMapping({
				ProviderId: providerId,
				TunerChannelId: channel.Id,
				ProviderChannelId: providerChannelId
			});
			options = {
				...current,
				TunerChannels: current.TunerChannels.map((entry) =>
					entry.Id === channel.Id
						? {
								...entry,
								ProviderChannelId: mapping.ProviderChannelId,
								ProviderChannelName: mapping.ProviderChannelName
							}
						: entry
				)
			};
		} catch {
			saveError = true;
		} finally {
			savingId = null;
		}
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
			return;
		}

		trapTabKey(panel, event);
	}
</script>

<div class="dialog-layer">
	<button
		class="scrim"
		type="button"
		tabindex="-1"
		aria-label={i18n.t('ButtonClose')}
		onclick={onClose}
	></button>

	<div
		bind:this={panel}
		class="dialog"
		role="dialog"
		aria-modal="true"
		aria-labelledby="channel-mapper-title"
		tabindex="-1"
		onkeydown={handleKeydown}
	>
		<header class="dialog-header">
			<h2 id="channel-mapper-title">{i18n.t('MapChannels')}</h2>
			<p class="provider">{providerName}</p>
			<button
				class="close"
				type="button"
				aria-label={i18n.t('ButtonClose')}
				onclick={onClose}
			>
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
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</button>
		</header>

		<p class="help">{i18n.t('App.LiveTvAdminChannelMappingHelp')}</p>

		{#if saveError}
			<p class="alert" role="alert">{i18n.t('App.LiveTvAdminChannelMapSaveError')}</p>
		{/if}

		{#if status === 'loading'}
			<Loading />
		{:else if status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('App.LiveTvAdminChannelMapLoadError')}
				onRetry={() => load()}
			/>
		{:else if !options || options.TunerChannels.length === 0}
			<p class="empty">{i18n.t('App.LiveTvAdminChannelMapEmpty')}</p>
		{:else}
			<div class="table-wrap">
				<table>
					<caption class="visually-hidden">{i18n.t('MapChannels')}</caption>
					<thead>
						<tr>
							<th scope="col">{i18n.t('App.LiveTvAdminTunerChannel')}</th>
							<th scope="col">{i18n.t('App.LiveTvAdminGuideChannel')}</th>
						</tr>
					</thead>
					<tbody>
						{#each options.TunerChannels as channel (channel.Id)}
							<tr>
								<th scope="row" class="channel-name">{channel.Name}</th>
								<td>
									<select
										aria-label={`${i18n.t('App.LiveTvAdminGuideChannel')} — ${channel.Name}`}
										value={channel.ProviderChannelId ?? ''}
										disabled={savingId === channel.Id}
										onchange={(event) =>
											void map(channel, event.currentTarget.value)}
									>
										<option value="" disabled>{i18n.t('App.LiveTvAdminUnmapped')}</option>
										{#each options.ProviderChannels as provider, index (provider.Id ?? index)}
											<option value={provider.Id ?? ''}>{provider.Name}</option>
										{/each}
									</select>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}

		<div class="actions">
			<button class="button" type="button" onclick={onClose}>{i18n.t('ButtonClose')}</button>
		</div>
	</div>
</div>

<style>
	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
	}

	.scrim {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
		cursor: pointer;
	}

	.dialog {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: min(640px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow-y: auto;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog-header {
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-areas:
			'title close'
			'provider close';
		gap: var(--space-4) var(--space-12);
		align-items: start;
	}

	h2 {
		grid-area: title;
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.provider {
		grid-area: provider;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.close {
		grid-area: close;
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-20);
		line-height: 1;
		cursor: pointer;
	}

	.close:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.help,
	.empty {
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

	.table-wrap {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: var(--space-8) var(--space-12);
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		vertical-align: middle;
	}

	thead th {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	tbody th {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-medium);
	}

	.channel-name {
		overflow-wrap: anywhere;
	}

	select {
		width: 100%;
		min-width: 0;
		min-height: var(--control-min);
		padding: 0 var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	select:focus-visible,
	.close:focus-visible,
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 1920px) {
		.button,
		select,
		.close {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
