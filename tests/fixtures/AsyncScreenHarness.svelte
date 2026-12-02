<script lang="ts">
	import { onMount } from 'svelte';

	import Empty from '#lib/ui/states/Empty.svelte';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	let { load }: { load: () => Promise<string[]> } = $props();

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let items = $state<string[]>([]);
	let error = $state<unknown>(null);

	async function run(): Promise<void> {
		status = 'loading';
		error = null;

		try {
			items = await load();
			status = 'ready';
		} catch (caught) {
			error = caught;
			status = 'error';
		}
	}

	onMount(() => {
		void run();
	});
</script>

{#if status === 'loading'}
	<Loading label="Chargement des films" variant="cards" />
{:else if status === 'error'}
	<ErrorState {error} onRetry={run} headingLevel={1} />
{:else if items.length === 0}
	<Empty
		title="Aucun film"
		description="Votre médiathèque ne contient encore aucun film."
		actionLabel="Réessayer"
		onAction={run}
		headingLevel={1}
	/>
{:else}
	<ul data-testid="loaded-items">
		{#each items as item (item)}
			<li>{item}</li>
		{/each}
	</ul>
{/if}
