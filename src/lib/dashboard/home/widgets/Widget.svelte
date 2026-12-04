<script lang="ts" module>
	// Compteur partagé par toutes les instances : deux widgets ne doivent jamais
	// produire le même `aria-labelledby`.
	let widgetCounter = 0;
</script>

<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- liens hash du routeur de la référence */
	import type { Snippet } from 'svelte';

	let {
		title,
		href,
		testId = undefined,
		children
	}: {
		title: string;
		href: string;
		testId?: string | undefined;
		children: Snippet;
	} = $props();

	widgetCounter += 1;
	const titleId = `dashboard-widget-title-${widgetCounter}`;
</script>

<section class="widget" aria-labelledby={titleId} data-testid={testId}>
	<h2 id={titleId} class="title">
		<a {href}>
			<span>{title}</span>
			<svg
				viewBox="0 0 24 24"
				width="18"
				height="18"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				focusable="false"
			>
				<path d="m9 6 6 6-6 6" />
			</svg>
		</a>
	</h2>

	<div class="body">
		{@render children()}
	</div>
</section>

<style>
	.widget {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		min-width: 0;
	}

	.title {
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-tight);
	}

	.title a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-4);
		min-height: var(--control-min);
		color: var(--color-text);
		text-decoration: none;
	}

	.title a:hover span {
		text-decoration: underline;
	}

	.title svg {
		flex: none;
		color: var(--color-text-muted);
	}

	.title a:hover svg {
		color: var(--color-text);
	}

	.body {
		min-width: 0;
	}

	@media (min-width: 1920px) {
		.title {
			font-size: var(--font-size-20);
		}

		.title a {
			min-height: var(--control-tv);
		}
	}
</style>
