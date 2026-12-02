<script lang="ts">
  import { onMount } from 'svelte';

  let { url }: { url: string } = $props();
  let items = $state<{ Id: string; Name: string }[]>([]);
  let error = $state('');

  onMount(async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      items = payload.Items ?? [];
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
  });
</script>

<section aria-label="remote media">
  {#if error}
    <p role="alert">{error}</p>
  {/if}
  <ul data-testid="remote-grid">
    {#each items as item (item.Id)}
      <li data-testid="remote-card">{item.Name}</li>
    {/each}
  </ul>
</section>
