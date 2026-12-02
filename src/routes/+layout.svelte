<script lang="ts">
	import '../app.css';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import AppShell from '#lib/layout/AppShell.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const i18n = getI18nStore();
</script>

<svelte:head>
	<title>{i18n.t('App.Title')}</title>
	<meta name="description" content={i18n.t('App.Description')} />
	<link rel="icon" href="favicon.svg" />
</svelte:head>

<AppShell>
	{@render children()}
</AppShell>
