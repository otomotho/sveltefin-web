<script lang="ts">
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';
	import {
		isStaleChunkError,
		scheduleReloadAfterStaleBuild
	} from '#lib/ui/states/stale-build.js';

	import type { MatchedResolution } from './match.js';
	import { renderScreen, type ScreenEntry } from './screens.js';
	import ScrollRestore from './ScrollRestore.svelte';

	let {
		entry,
		resolution,
		scrollTarget
	}: {
		entry: ScreenEntry;
		resolution: MatchedResolution;
		scrollTarget: number;
	} = $props();

	// Un `import()` peut échouer (réseau, déploiement partiel, cache corrompu) :
	// `svelte:boundary` n'attrape pas les rejets d'un `{#await}`, donc l'erreur est
	// gérée ici et « Réessayer » relance le téléchargement du chunk.
	// Requêtes de données lancées avant l'import : elles chevauchent le
	// téléchargement du chunk de l'écran (voir `screens.ts`).
	entry.prefetch?.({ resolution });

	let attempt = $state(0);

	function retry(): void {
		attempt += 1;
	}
</script>

{#key attempt}
	{#await entry.load()}
		<!-- Réserve la hauteur de l'écran : le contenu qui arrive ne décale pas la page. -->
		<div class="screen-pending" data-testid="screen-pending">
			<Loading />
		</div>
	{:then loaded}
		{@const Screen = renderScreen(loaded)}
		{@const screenProps = entry.props?.({ resolution }) ?? {}}
		<Screen {...screenProps} />
		<ScrollRestore y={scrollTarget} />
	{:catch error}
		{#if isStaleChunkError(error) && scheduleReloadAfterStaleBuild()}
			<!-- Chunk de l'ancien build : rechargement programmé. -->
			<div class="screen-pending" data-testid="screen-reloading">
				<Loading />
			</div>
		{:else}
			<div class="screen-error">
				<ErrorState {error} headingLevel={1} onRetry={retry} />
				<ScrollRestore y={scrollTarget} />
			</div>
		{/if}
	{/await}
{/key}

<style>
	.screen-pending,
	.screen-error {
		width: 100%;
		max-width: var(--content-max);
		min-height: calc(100vh - var(--header-height));
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
		box-sizing: border-box;
	}

	@media (min-width: 640px) {
		.screen-pending,
		.screen-error {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}
	}

	@media (min-width: 1024px) {
		.screen-pending,
		.screen-error {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
