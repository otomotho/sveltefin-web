<script lang="ts">
	let boom = $state(false);

	function explode(): never {
		throw new Error('render failed: token=SECRET-TOKEN');
	}
</script>

{#if boom}
	{explode()}
{/if}

<button type="button" onclick={() => (boom = true)}>Provoquer une erreur</button>
