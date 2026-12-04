<script lang="ts">
	import { stateHeadingFontSize } from './heading-size.js';

	type HeadingLevel = 1 | 2 | 3;

	let {
		title,
		description,
		actionLabel,
		actionHref,
		onAction,
		headingLevel = 2
	}: {
		title: string;
		description?: string;
		actionLabel?: string;
		actionHref?: string;
		onAction?: () => void | Promise<void>;
		headingLevel?: HeadingLevel;
	} = $props();

	const heading = $derived(`h${headingLevel}` as const);
	const titleSize = $derived(stateHeadingFontSize(headingLevel));
</script>

<section class="empty" aria-label={title}>
	<svelte:element this={heading} class="title" style:font-size={titleSize}>{title}</svelte:element>

	{#if description}
		<p class="description">{description}</p>
	{/if}

	{#if actionHref && actionLabel}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- destination fournie par l'appelant -->
		<a class="action" href={actionHref}>{actionLabel}</a>
	{:else if actionLabel && onAction}
		<button class="action" type="button" onclick={onAction}>{actionLabel}</button>
	{/if}
</section>

<style>
	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		width: 100%;
		max-width: 62ch;
	}

	.title {
		margin: 0;
		line-height: var(--line-height-tight);
		letter-spacing: -0.01em;
		text-wrap: balance;
	}

	.description {
		margin: var(--space-12) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	.action {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-24);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		cursor: pointer;
	}

	.action:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 1920px) {
		.action {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
