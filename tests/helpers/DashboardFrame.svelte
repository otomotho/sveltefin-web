<script lang="ts">
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import type { MatchedResolution } from '#lib/router/match.js';

	// Cadre admin minimal pour les tests de `DashboardShell` : le conteneur
	// générique (DashboardPage) a été remplacé par l'écran réel de chaque route.
	let { resolution }: { resolution: MatchedResolution } = $props();
</script>

<DashboardShell {resolution}>
	<p data-testid="dashboard-frame-content">Contenu</p>
</DashboardShell>
