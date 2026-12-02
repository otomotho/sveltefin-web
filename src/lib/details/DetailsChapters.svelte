<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- route hash de la référence (#28) */
	import type { ChapterInfo } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		chapters,
		itemId
	}: {
		chapters: ChapterInfo[];
		itemId: string;
	} = $props();

	const i18n = getI18nStore();

	function timeLabel(ticks: number | null | undefined): string {
		const totalSeconds = Math.max(0, Math.round((ticks ?? 0) / 10_000_000));
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor((totalSeconds % 3600) / 60);
		const seconds = totalSeconds % 60;
		const pad = (value: number): string => String(value).padStart(2, '0');

		return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
	}

	function href(ticks: number | null | undefined): string {
		const start = ticks ?? 0;
		const base = `#/video?id=${encodeURIComponent(itemId)}`;
		return start > 0 ? `${base}&startPositionTicks=${start}` : base;
	}
</script>

<section class="chapters" aria-labelledby="details-chapters-title">
	<h2 id="details-chapters-title" class="chapters-title">{i18n.t('App.DetailsChapters')}</h2>
	<ol class="chapter-list">
		{#each chapters as chapter, index (chapter.StartPositionTicks ?? index)}
			<li class="chapter">
				<a class="chapter-link" href={href(chapter.StartPositionTicks)}>
					<span class="chapter-time">{timeLabel(chapter.StartPositionTicks)}</span>
					<span class="chapter-name">{chapter.Name ?? ''}</span>
				</a>
			</li>
		{/each}
	</ol>
</section>

<style>
	.chapters {
		margin-top: var(--space-24);
	}

	.chapters-title {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.chapter-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.chapter-link {
		display: flex;
		gap: var(--space-12);
		align-items: baseline;
		min-height: var(--control-min);
		padding: var(--space-4) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		color: var(--color-text);
		text-decoration: none;
	}

	.chapter-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.chapter-time {
		color: var(--color-accent-text);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.chapter-name {
		min-width: 0;
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}
</style>
