<script lang="ts">
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { formatClock, formatDayLong, formatDayTab, formatProgramRange } from './format.js';
	import type { LiveTvStore } from './store.svelte.js';
	import { GUIDE_DAY_MS, GUIDE_CELL_MINUTES, isAiring, programSlot } from './window.js';

	let {
		store,
		onSelectProgram
	}: {
		store: LiveTvStore;
		onSelectProgram: (program: BaseItemDto, trigger: HTMLElement) => void;
	} = $props();

	const i18n = getI18nStore();

	let root = $state<HTMLElement | null>(null);
	let atScrollEnd = $state(false);
	let daysAtEnd = $state(false);

	const days = $derived(store.days);
	const channels = $derived(store.channels);
	const window = $derived(store.window);
	const now = $derived(store.nowMs());
	const slots = $derived(
		Array.from({ length: (GUIDE_DAY_MS / (GUIDE_CELL_MINUTES * 60_000)) | 0 }, (_, index) => ({
			index,
			date: new Date(window.start.getTime() + index * GUIDE_CELL_MINUTES * 60_000)
		}))
	);
	const nowPercent = $derived(
		now >= window.start.getTime() && now < window.dayEnd.getTime()
			? ((now - window.start.getTime()) / GUIDE_DAY_MS) * 100
			: null
	);

	function selectDay(day: Date): void {
		if (store.isSelectedDay(day)) return;
		void store.selectDate(day);
	}

	function cellFor(channelIndex: number, programIndex: number): HTMLElement | null {
		return (
			root?.querySelector<HTMLElement>(
				`[data-channel-index="${channelIndex}"][data-program-index="${programIndex}"]`
			) ?? null
		);
	}

	function indexAt(programs: readonly BaseItemDto[], program: BaseItemDto): number {
		const start = Date.parse(program.StartDate ?? '');
		const index = programs.findIndex((candidate) => {
			const candidateStart = Date.parse(candidate.StartDate ?? '');
			const candidateEnd = Date.parse(candidate.EndDate ?? '');
			return candidateStart <= start && start < candidateEnd;
		});
		return index >= 0 ? index : 0;
	}

	/**
	 * Navigation clavier de la référence (`guide.js:onInputCommand`) : gauche et
	 * droite dans une chaîne, haut et bas vers la chaîne voisine en gardant
	 * l'heure, Début/Fin aux extrémités de la journée.
	 */
	function onKeyDown(
		event: KeyboardEvent,
		channelIndex: number,
		programIndex: number,
		program: BaseItemDto
	): void {
		const programs = store.programsFor(channels[channelIndex]?.Id ?? '');
		let targetChannel = channelIndex;
		let targetProgram: number;

		switch (event.key) {
			case 'ArrowRight':
				targetProgram = Math.min(programIndex + 1, programs.length - 1);
				break;
			case 'ArrowLeft':
				targetProgram = Math.max(programIndex - 1, 0);
				break;
			case 'ArrowDown':
			case 'ArrowUp': {
				const nextChannel = channelIndex + (event.key === 'ArrowDown' ? 1 : -1);
				if (nextChannel < 0 || nextChannel >= channels.length) return;
				const nextPrograms = store.programsFor(channels[nextChannel]?.Id ?? '');
				targetChannel = nextChannel;
				targetProgram = indexAt(nextPrograms, program);
				break;
			}
			case 'Home':
				targetProgram = 0;
				break;
			case 'End':
				targetProgram = programs.length - 1;
				break;
			default:
				return;
		}

		event.preventDefault();
		cellFor(targetChannel, targetProgram)?.focus();
	}

	function onCellClick(event: MouseEvent, program: BaseItemDto): void {
		onSelectProgram(program, event.currentTarget as HTMLElement);
	}

	/**
	 * Une grille de 24 h est toujours plus large que l'écran : le fondu de fin
	 * signale que le contenu continue, puis disparaît une fois la grille
	 * parcourue pour ne jamais masquer les dernières colonnes.
	 */
	function onScroll(event: Event): void {
		const element = event.currentTarget as HTMLElement;
		atScrollEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
	}

	/** Même règle pour les onglets de jours, scrollables sur mobile. */
	function onDaysScroll(event: Event): void {
		const element = event.currentTarget as HTMLElement;
		daysAtEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
	}
</script>

<section
	class="guide"
	data-testid="livetv-guide"
	bind:this={root}
	aria-label={i18n.t('Guide')}
>
	<div class="guide-header">
		<div class="day-tabs" class:at-end={daysAtEnd} role="tablist" aria-label={i18n.t('App.LiveTvGuideDays')} onscroll={onDaysScroll}>
			{#each days as day (day.getTime())}
				<button
					type="button"
					role="tab"
					class="day-tab"
					class:active={store.isSelectedDay(day)}
					aria-selected={store.isSelectedDay(day)}
					data-testid="livetv-guide-day"
					onclick={() => selectDay(day)}
				>
					{formatDayTab(day, i18n.locale)}
				</button>
			{/each}
		</div>
		<p class="guide-date">{formatDayLong(store.selectedDate, i18n.locale)}</p>
	</div>

	{#if store.programsStatus === 'loading'}
		<p class="guide-status" role="status">{i18n.t('App.Loading')}</p>
	{:else if store.programsStatus === 'ready' && store.programs.length === 0}
		<p class="guide-status" role="status">{i18n.t('App.LiveTvGuideEmpty')}</p>
	{/if}

	<div class="guide-scroll-frame" class:at-end={atScrollEnd}>
		<div class="guide-scroll" onscroll={onScroll}>
			<div class="guide-inner">
				<div class="guide-row header-row" aria-hidden="true">
				<div class="channel-cell corner">{i18n.t('Channels')}</div>
				<div class="track timeslots">
					{#each slots as slot (slot.index)}
						<span class="timeslot" style:left={`${(slot.index / slots.length) * 100}%`}>
							{formatClock(slot.date, i18n.locale)}
						</span>
					{/each}
				</div>
			</div>

			{#each channels as channel, channelIndex (channel.Id)}
				{@const programs = store.programsFor(channel.Id ?? '')}
				<div class="guide-row">
					<div class="channel-cell channel">
						<span class="channel-number" aria-hidden="true">
							{channel.ChannelNumber ?? '—'}
						</span>
						<span class="channel-name">{channel.Name}</span>
					</div>

					<div class="track">
						{#each programs as program, programIndex (program.Id ?? `${channel.Id}-${programIndex}`)}
							{@const slot = programSlot(program, window.start.getTime())}
							{#if slot.width > 0}
								<button
									type="button"
									class="program"
									class:live={isAiring(program, now)}
									style:left={`${slot.left}%`}
									style:width={`${slot.width}%`}
									data-testid="livetv-program"
									data-channel-index={channelIndex}
									data-program-index={programIndex}
									aria-current={isAiring(program, now) ? 'true' : undefined}
									aria-label={`${program.Name ?? ''}, ${formatProgramRange(program, i18n.locale)}`}
									title={program.Name ?? undefined}
									onclick={(event) => onCellClick(event, program)}
									onkeydown={(event) => onKeyDown(event, channelIndex, programIndex, program)}
								>
									<span class="program-name">{program.Name}</span>
									<span class="program-time">{formatProgramRange(program, i18n.locale)}</span>
								</button>
							{/if}
						{/each}

						{#if nowPercent !== null}
							<span class="now-line" style:left={`${nowPercent}%`} aria-hidden="true"></span>
						{/if}
					</div>
				</div>
			{/each}
			</div>
		</div>
	</div>
</section>

<style>
	.guide {
		--guide-hour-width: 112px;
		--guide-channel-width: 132px;
		--guide-fade-start: 56px;
		--guide-fade-clear: 24px;

		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		width: 100%;
		min-width: 0;
	}

	.guide-header {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.day-tabs {
		display: flex;
		gap: var(--space-8);
		overflow-x: auto;
		padding-bottom: var(--space-4);
		-webkit-mask-image: linear-gradient(
			to right,
			var(--color-surface) calc(100% - 40px),
			transparent calc(100% - 16px),
			transparent 100%
		);
		mask-image: linear-gradient(
			to right,
			var(--color-surface) calc(100% - 40px),
			transparent calc(100% - 16px),
			transparent 100%
		);
	}

	.day-tabs.at-end {
		-webkit-mask-image: none;
		mask-image: none;
	}

	.day-tab {
		flex: 0 0 auto;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		white-space: nowrap;
		cursor: pointer;
	}

	.day-tab:hover {
		border-color: var(--color-accent);
	}

	.day-tab:focus-visible,
	.program:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
		z-index: 3;
	}

	.day-tab.active {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	.guide-date {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-transform: capitalize;
	}

	.guide-status {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.guide-scroll-frame {
		position: relative;
		width: 100%;
		min-width: 0;
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.guide-scroll {
		width: 100%;
		overflow-x: auto;
		/* Fondu de fin : le header ne s'arrête jamais sur un libellé tronqué. */
		-webkit-mask-image: linear-gradient(
			to right,
			var(--color-surface) calc(100% - var(--guide-fade-start)),
			transparent calc(100% - var(--guide-fade-clear)),
			transparent 100%
		);
		mask-image: linear-gradient(
			to right,
			var(--color-surface) calc(100% - var(--guide-fade-start)),
			transparent calc(100% - var(--guide-fade-clear)),
			transparent 100%
		);
	}

	.guide-scroll-frame.at-end .guide-scroll {
		-webkit-mask-image: none;
		mask-image: none;
	}

	.guide-inner {
		min-width: calc(var(--guide-channel-width) + 24 * var(--guide-hour-width));
	}

	.guide-row {
		display: grid;
		grid-template-columns: var(--guide-channel-width) minmax(0, 1fr);
		border-bottom: 1px solid var(--color-border);
	}

	.guide-row:last-child {
		border-bottom: none;
	}

	.channel-cell {
		position: sticky;
		left: 0;
		z-index: 2;
		display: flex;
		gap: var(--space-8);
		align-items: center;
		padding: var(--space-8) var(--space-12);
		border-right: 1px solid var(--color-border);
		background: var(--color-surface);
	}

	.corner {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		text-transform: uppercase;
	}

	.channel {
		min-width: 0;
	}

	.channel-number {
		flex: 0 0 auto;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.channel-name {
		overflow: hidden;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.track {
		position: relative;
		min-width: calc(24 * var(--guide-hour-width));
		height: var(--space-64);
	}

	.header-row .track {
		height: var(--space-32);
	}

	.timeslots {
		overflow: hidden;
	}

	.timeslot {
		position: absolute;
		top: var(--space-8);
		padding-left: var(--space-4);
		border-left: 1px solid var(--color-border);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.program {
		position: absolute;
		top: var(--space-4);
		bottom: var(--space-4);
		z-index: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
		justify-content: center;
		min-width: 0;
		overflow: hidden;
		padding: 0 var(--space-4);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.program:hover {
		border-color: var(--color-accent);
	}

	.program.live {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.program-name {
		display: -webkit-box;
		overflow: hidden;
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-medium);
		line-height: var(--line-height-tight);
		line-clamp: 2;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
	}

	.program-time {
		overflow: hidden;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.now-line {
		position: absolute;
		top: 0;
		bottom: 0;
		/* Derrière les programmes : le trait ne barre jamais le titre. */
		z-index: 0;
		width: 1px;
		background: var(--color-danger);
		opacity: 0.55;
		pointer-events: none;
	}

	@media (min-width: 768px) {
		.guide {
			--guide-hour-width: 176px;
			--guide-channel-width: 176px;
		}
	}

	@media (max-width: 767px) {
		.guide {
			--guide-fade-start: 80px;
			--guide-fade-clear: 48px;
		}

		.program-time {
			display: none;
		}
	}

	@media (min-width: 1280px) {
		.guide {
			--guide-hour-width: 192px;
		}
	}

	@media (min-width: 1920px) {
		.guide {
			--guide-hour-width: 208px;
			--guide-channel-width: 208px;
		}

		.day-tab {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}

		.track {
			height: var(--header-height-tv);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.program {
			transition: none;
		}
	}
</style>
