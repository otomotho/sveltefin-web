<script lang="ts">
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';

	import SettingsPanel from './SettingsPanel.svelte';

	/**
	 * Page « Général » du dashboard (`#/dashboard/settings`).
	 *
	 * Le titre H1 est « Paramètres », comme la référence
	 * (`src/apps/dashboard/routes/settings/index.tsx` : `<Typography variant='h1'>`
	 * rend `Settings`), tandis que l'entrée de navigation reste « Général »
	 * (`General`, `src/apps/dashboard/components/drawer/sections/ServerDrawerSection.tsx`).
	 */
	let {
		resolution,
		client = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
</script>

<DashboardShell {resolution} title={i18n.t('Settings')}>
	<SettingsPanel {client} />
</DashboardShell>
