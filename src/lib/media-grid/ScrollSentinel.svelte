<script lang="ts">
	/**
	 * Sentinelle de scroll infini : appelle `onVisible` à l'approche du bas de
	 * page. Partagée par la grille (`MediaGrid`) et la liste (`#/list`).
	 */
	import { untrack } from 'svelte';

	let {
		onVisible,
		testId = 'media-grid-sentinel',
		rootMargin = '600px 0px'
	}: {
		onVisible: () => void;
		testId?: string;
		rootMargin?: string;
	} = $props();

	let node = $state<HTMLElement | null>(null);

	$effect(() => {
		const target = node;
		const Observer = globalThis.IntersectionObserver;
		if (!target || typeof Observer !== 'function') return;

		const observer = new Observer(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) untrack(onVisible);
			},
			{ rootMargin }
		);

		observer.observe(target);
		return () => observer.disconnect();
	});
</script>

<div class="sentinel" bind:this={node} data-testid={testId} aria-hidden="true"></div>

<style>
	.sentinel {
		width: 100%;
		height: 1px;
	}
</style>
