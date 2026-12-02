<script lang="ts">
	import { onMount } from 'svelte';
	import type {
		BaseItemDto,
		BaseItemDtoQueryResult
	} from '@jellyfin/sdk/lib/generated-client/models';

	let { url }: { url: string } = $props();

	let items = $state<BaseItemDto[]>([]);
	let error = $state('');

	onMount(async () => {
		try {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const payload = (await response.json()) as BaseItemDtoQueryResult;
			items = payload.Items ?? [];
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	});
</script>

<section aria-label="Médiathèque">
	{#if error}
		<p role="alert">{error}</p>
	{/if}
	<ul data-testid="shelf">
		{#each items as item (item.Id)}
			<li data-testid="shelf-item">{item.Name}</li>
		{/each}
	</ul>
</section>
