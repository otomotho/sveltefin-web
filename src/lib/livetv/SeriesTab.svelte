<script lang="ts">
	/*
	 * Onglet « Séries » : enregistrements récurrents, un par série suivie.
	 *
	 * Même requête que `livetvseriestimers.js` : `getLiveTvSeriesTimers({
	 * SortBy: 'SortName', SortOrder: 'Ascending' })`. Les lignes de la carte
	 * reprennent `showSeriesTimerTime` / `showSeriesTimerChannel` de
	 * `cardBuilder` (« N'importe quand », « Toutes les chaînes »). L'arrêt d'une
	 * série passe par `cancelSeriesTimerWithConfirmation` (dialogue de la page).
	 */
	import type { SeriesTimerInfoDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DvrCard from './DvrCard.svelte';
	import { seriesTimerChannel, seriesTimerTime } from './dvr.js';
	import type { DvrStore } from './dvr-store.svelte.js';

	let {
		store,
		onCancel
	}: {
		store: DvrStore;
		onCancel: (timer: SeriesTimerInfoDto) => void;
	} = $props();

	const i18n = getI18nStore();

	function meta(timer: SeriesTimerInfoDto): string[] {
		return [
			seriesTimerTime(timer, i18n.locale, i18n.t('Anytime')),
			seriesTimerChannel(timer, i18n.t('AllChannels'), i18n.t('OneChannel'))
		];
	}

	function fallback(timer: SeriesTimerInfoDto): string {
		return timer.Name?.trim().charAt(0) || '·';
	}
</script>

<div class="dvr-tab" data-testid="livetv-series">
	{#if store.seriesTimersStatus === 'idle' || store.seriesTimersStatus === 'loading'}
		<Loading variant="cards" />
	{:else if store.seriesTimersStatus === 'error'}
		<ErrorState
			error={store.seriesTimersError}
			title={i18n.t('App.LiveTvErrorTitle')}
			message={i18n.t('App.LiveTvErrorHelp')}
			headingLevel={2}
			onRetry={() => store.loadSeriesTimers(true)}
		/>
	{:else if store.seriesTimers.length === 0}
		<Empty
			title={i18n.t('App.LiveTvNoSeriesTimers')}
			description={i18n.t('App.LiveTvNoSeriesTimersHelp')}
			headingLevel={2}
		/>
	{:else}
		<ul class="dvr-grid">
			{#each store.seriesTimers as timer (timer.Id)}
				<li data-testid="livetv-series-timer">
					<DvrCard
						title={timer.Name ?? ''}
						meta={meta(timer)}
						fallback={fallback(timer)}
						actionLabel={i18n.t('HeaderCancelSeries')}
						onAction={() => onCancel(timer)}
						actionTestId="livetv-series-cancel"
					/>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.dvr-tab {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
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
</style>
