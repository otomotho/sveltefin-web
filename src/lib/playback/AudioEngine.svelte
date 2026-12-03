<script lang="ts">
	import { getAudioEngine } from './audio-engine.svelte.js';

	/**
	 * Montage unique du moteur audio (#38). Aucune UI : la page file (#45) et la
	 * barre now-playing (#47) le consomment. En DEV seulement, un nœud masqué
	 * expose l'état de la file pour le e2e (rechargement, index courant).
	 */
	const engine = getAudioEngine();
	const dev = import.meta.env.DEV;

	let element = $state<HTMLAudioElement | null>(null);

	$effect(() => {
		if (element) engine.attach(element);
	});
</script>

<audio
	bind:this={element}
	class="audio-engine"
	data-testid="audio-element"
	preload="auto"
	hidden
></audio>

{#if dev}
	<div
		hidden
		data-testid="audio-engine-state"
		data-status={engine.status}
		data-index={engine.queue.index}
		data-items={engine.queue.items.map((entry) => entry.itemId).join(',')}
		data-repeat={engine.queue.repeat}
		data-shuffle={engine.queue.shuffled ? 'true' : 'false'}
	></div>
{/if}

<style>
	.audio-engine {
		display: none;
	}
</style>
