<script lang="ts">
	import '../app.css';
	import AppShell from '#lib/layout/AppShell.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<title>Sveltefin — Squelette</title>
	<meta
		name="description"
		content="Squelette SPA statique de Sveltefin, remplacement drop-in de jellyfin-web."
	/>
	<link rel="icon" href="favicon.svg" />
</svelte:head>

<AppShell>
	{@render children()}
</AppShell>
