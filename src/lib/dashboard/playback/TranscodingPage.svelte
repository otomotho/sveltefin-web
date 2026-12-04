<script lang="ts">
	import type { JellyfinApiClient } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import type { MatchedResolution } from '#lib/router/match.js';

	import TranscodingPanel from './TranscodingPanel.svelte';

	let {
		resolution,
		client = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();
</script>

<DashboardShell {resolution}>
	<TranscodingPanel {client} />
</DashboardShell>
