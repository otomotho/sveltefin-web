<script lang="ts">
	let boom = $state(false);

	function explode(): never {
		const error = new Error('render failed');
		// Propriétés sensibles qui ne doivent jamais atteindre l'UI ni la console :
		// seul { name, message, stack } est journalisé en DEV.
		Object.assign(error, {
			token: 'SECRET-TOKEN',
			request: { headers: { Authorization: 'Bearer SECRET-TOKEN' }, body: 'SECRET-BODY' }
		});
		throw error;
	}
</script>

{#if boom}
	{explode()}
{/if}

<button type="button" onclick={() => (boom = true)}>Provoquer une erreur</button>
