<script lang="ts">
	import { libraryIconName, libraryIconPath } from './library-icon.js';

	let { collectionType }: { collectionType?: string | null } = $props();

	const name = $derived(libraryIconName(collectionType));
</script>

<span class="library-icon" data-testid="library-icon" aria-hidden="true">
	<svg viewBox="0 0 24 24" focusable="false">
		<path d={libraryIconPath(name)} />
	</svg>
</span>

<style>
	.library-icon {
		display: grid;
		place-items: center;
		width: 100%;
		height: 100%;
		color: var(--color-text-muted);
	}

	svg {
		width: 40%;
		max-width: var(--space-64);
		height: auto;
		fill: currentColor;
	}
</style>
