<script lang="ts">
	import RouteBoundary from '#lib/ui/states/RouteBoundary.svelte';

	import BoomScreen from './BoomScreen.svelte';
</script>

<header data-testid="outer-header">En-tête du shell</header>
<main>
	<RouteBoundary>
		<BoomScreen />
	</RouteBoundary>
</main>
