<script lang="ts">
	/*
	 * Onglet « Programmations » : minuteurs planifiés.
	 *
	 * Même requête que `livetvschedule.js` : `getLiveTvTimers({ IsActive: false,
	 * IsScheduled: true })`, groupée par date comme `getTimersHtml`
	 * (`livetvcomponents.js`). L'annulation reprend
	 * `cancelTimerWithConfirmation` (le dialogue vit dans la page).
	 */
	import type { TimerInfoDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import DvrCard from './DvrCard.svelte';
	import { groupTimersByDay } from './dvr.js';
	import type { DvrStore } from './dvr-store.svelte.js';
	import { formatProgramRange } from './format.js';

	let {
		store,
		onCancel
	}: {
		store: DvrStore;
		onCancel: (timer: TimerInfoDto) => void;
	} = $props();

	const i18n = getI18nStore();
	const groups = $derived(groupTimersByDay(store.timers, i18n.locale));

	function channel(timer: TimerInfoDto): string {
		return timer.ChannelName?.trim() || '';
	}

	function fallback(timer: TimerInfoDto): string {
		return timer.Name?.trim().charAt(0) || timer.ChannelName?.trim().charAt(0) || '·';
	}
</script>

<div class="dvr-tab" data-testid="livetv-schedule">
	{#if store.timersStatus === 'idle' || store.timersStatus === 'loading'}
		<Loading variant="cards" />
	{:else if store.timersStatus === 'error'}
		<ErrorState
			error={store.timersError}
			title={i18n.t('App.LiveTvErrorTitle')}
			message={i18n.t('App.LiveTvErrorHelp')}
			headingLevel={2}
			onRetry={() => store.loadTimers(true)}
		/>
	{:else if store.timers.length === 0}
		<Empty
			title={i18n.t('App.LiveTvNoTimers')}
			description={i18n.t('App.LiveTvNoTimersHelp')}
			headingLevel={2}
		/>
	{:else}
		{#each groups as group (group.key)}
			<section class="dvr-section" data-testid={`livetv-timers-${group.key}`}>
				<!-- Un minuteur sans date reste listé sans en-tête : jamais un titre nu. -->
				{#if group.label}
					<h2>{group.label}</h2>
				{/if}
				<ul class="dvr-grid">
					{#each group.items as timer (timer.Id)}
						<li data-testid="livetv-timer">
							<DvrCard
								title={timer.Name ?? ''}
								meta={[channel(timer), formatProgramRange(timer, i18n.locale)]}
								fallback={fallback(timer)}
								actionLabel={i18n.t('HeaderCancelRecording')}
								onAction={() => onCancel(timer)}
								actionTestId="livetv-timer-cancel"
							/>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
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
		text-transform: capitalize;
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
