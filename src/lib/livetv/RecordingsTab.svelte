<script lang="ts">
	/*
	 * Onglet « Enregistrements » : enregistrements en cours et terminés.
	 *
	 * La référence charge `getLiveTvRecordings({ Limit: 12 })` (derniers
	 * enregistrements, `livetvrecordings.js`) ; un enregistrement en cours porte
	 * `Status=InProgress`. Ici les deux groupes sont séparés en sections : la
	 * section « En cours » n'existe que s'il y a des captures actives, jamais de
	 * titre nu.
	 */
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { cardImage, imageUrl } from '#lib/ui/media-card/image.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DvrCard from './DvrCard.svelte';
	import { splitRecordings } from './dvr.js';
	import type { DvrStore } from './dvr-store.svelte.js';
	import { formatProgramRange } from './format.js';

	let {
		store,
		baseUrl,
		accessToken,
		onDelete
	}: {
		store: DvrStore;
		baseUrl: string;
		accessToken: string | undefined;
		onDelete: (recording: BaseItemDto) => void;
	} = $props();

	const i18n = getI18nStore();

	const groups = $derived(splitRecordings(store.recordings));
	const failed = $derived(store.recordingsStatus === 'error');

	function image(item: BaseItemDto): string | null {
		const found = cardImage(item, 'backdrop');
		return found ? imageUrl(baseUrl, accessToken, found, 'backdrop') : null;
	}

	function fallback(item: BaseItemDto): string {
		return item.Name?.trim().charAt(0) || '·';
	}

	function playHref(item: BaseItemDto): string {
		return `#/video?${new URLSearchParams({ id: item.Id ?? '' }).toString()}`;
	}

	function meta(item: BaseItemDto): string[] {
		return [item.ChannelName?.trim() || item.SeriesName?.trim() || '', formatProgramRange(item, i18n.locale)];
	}
</script>

<div class="dvr-tab" data-testid="livetv-recordings">
	{#if store.recordingsStatus === 'idle' || store.recordingsStatus === 'loading'}
		<Loading variant="cards" />
	{:else if failed}
		<ErrorState
			error={store.recordingsError}
			title={i18n.t('App.LiveTvErrorTitle')}
			message={i18n.t('App.LiveTvErrorHelp')}
			headingLevel={2}
			onRetry={() => store.loadRecordings(true)}
		/>
	{:else if store.recordings.length === 0}
		<Empty
			title={i18n.t('App.LiveTvNoRecordings')}
			description={i18n.t('App.LiveTvNoRecordingsHelp')}
			headingLevel={2}
		/>
	{:else}
		{#if groups.active.length > 0}
			<section class="dvr-section" data-testid="livetv-recordings-active">
				<h2>{i18n.t('HeaderActiveRecordings')}</h2>
				<ul class="dvr-grid">
					{#each groups.active as item (item.Id)}
						<li data-testid="livetv-recording">
							<DvrCard
								title={item.Name ?? ''}
								meta={meta(item)}
								badge={i18n.t('App.LiveTvRecordingInProgress')}
								image={image(item)}
								fallback={fallback(item)}
								href={playHref(item)}
								hrefLabel={i18n.t('Play')}
								actionLabel={item.CanDelete ? i18n.t('Delete') : null}
								onAction={item.CanDelete ? () => onDelete(item) : null}
								actionTestId="livetv-recording-delete"
							/>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if groups.completed.length > 0}
			<section class="dvr-section" data-testid="livetv-recordings-completed">
				<h2>{i18n.t('HeaderLatestRecordings')}</h2>
				<ul class="dvr-grid">
					{#each groups.completed as item (item.Id)}
						<li data-testid="livetv-recording">
							<DvrCard
								title={item.Name ?? ''}
								meta={meta(item)}
								image={image(item)}
								fallback={fallback(item)}
								href={playHref(item)}
								hrefLabel={i18n.t('Play')}
								actionLabel={item.CanDelete ? i18n.t('Delete') : null}
								onAction={item.CanDelete ? () => onDelete(item) : null}
								actionTestId="livetv-recording-delete"
							/>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>

<style>
	.dvr-tab {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
	}

	.dvr-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.dvr-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: var(--space-16);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	@media (max-width: 767px) {
		.dvr-grid {
			grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
			gap: var(--space-12);
		}
	}

	@media (min-width: 1920px) {
		h2 {
			font-size: var(--font-size-24);
		}
	}
</style>
