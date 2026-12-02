<script lang="ts">
	import AppShell from '#lib/layout/AppShell.svelte';
	import type { LayoutMode } from '#lib/layout/detect.js';
	import type { ConnectionStore } from '#lib/session/connection.svelte.js';

	let {
		layout,
		connection
	}: {
		layout?: LayoutMode;
		connection?: ConnectionStore;
	} = $props();
</script>

<AppShell {layout} {connection}>
	<h1>Contenu de test</h1>
</AppShell>
