<script lang="ts">
	import type { Snippet } from 'svelte';

	import ErrorState from './ErrorState.svelte';

	// Frontière par route : une erreur de rendu d'un écran affiche l'état d'erreur dans
	// la zone de contenu, sans toucher au header ni au drawer (rendus par le shell),
	// et sans copier l'erreur dans la console — seul le message traduit est exposé.
	let { children }: { children: Snippet } = $props();
</script>

<svelte:boundary onerror={() => {}}>
	{@render children()}

	{#snippet failed(error, reset)}
		<div class="boundary-page">
			<ErrorState {error} onRetry={reset} headingLevel={1} />
		</div>
	{/snippet}
</svelte:boundary>

<style>
	.boundary-page {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	@media (min-width: 640px) {
		.boundary-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.boundary-page {
			padding: var(--space-64) var(--space-32) var(--space-48);
		}
	}
</style>
