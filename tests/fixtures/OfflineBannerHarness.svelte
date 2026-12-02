<script lang="ts">
	import OfflineBanner from '#lib/ui/states/OfflineBanner.svelte';

	let online = $state(true);
</script>

<header data-testid="page-header">En-tête</header>
<OfflineBanner {online} />
<main data-testid="page-content">Contenu de la page</main>
<button type="button" onclick={() => (online = !online)}>Basculer la connexion</button>
