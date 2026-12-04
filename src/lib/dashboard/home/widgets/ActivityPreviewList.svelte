<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence */
	import type { ActivityPreview } from '../model.js';

	let {
		entries,
		href,
		showOverview = false
	}: {
		entries: readonly ActivityPreview[];
		href: string;
		showOverview?: boolean;
	} = $props();
</script>

<ul class="list">
	{#each entries as entry (entry.id)}
		<li>
			<a {href} class="entry">
				<span class="marker" data-tone={entry.tone} aria-hidden="true"></span>
				<span class="text">
					<span class="name">{entry.name}</span>
					<span class="date">{entry.date}</span>
					{#if showOverview && entry.overview}
						<span class="overview">{entry.overview}</span>
					{/if}
				</span>
			</a>
		</li>
	{/each}
</ul>

<style>
	.list {
		display: grid;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.entry {
		display: flex;
		align-items: flex-start;
		gap: var(--space-8);
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		color: var(--color-text);
		text-decoration: none;
		box-sizing: border-box;
	}

	.entry:hover {
		border-color: var(--color-border);
		background: var(--color-surface-raised);
	}

	.marker {
		flex: none;
		width: var(--space-8);
		height: var(--space-8);
		margin-top: 6px;
		border-radius: 50%;
		background: var(--color-text-muted);
	}

	.marker[data-tone='info'] {
		background: var(--color-accent);
	}

	.marker[data-tone='warning'] {
		background: var(--color-warning);
	}

	.marker[data-tone='error'] {
		background: var(--color-danger);
	}

	.text {
		display: grid;
		gap: var(--space-4);
		min-width: 0;
	}

	.name {
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
		overflow-wrap: anywhere;
	}

	.date,
	.overview {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		line-height: var(--line-height-body);
		overflow-wrap: anywhere;
	}

	@media (min-width: 1920px) {
		.name {
			font-size: var(--font-size-16);
		}

		.entry {
			min-height: var(--control-tv);
		}
	}
</style>
