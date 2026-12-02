<script lang="ts">
  import MediaGrid from '../lib/MediaGrid.svelte';
  import { items } from '../lib/items';

  let refreshCount = $state(0);
  const view = $derived([...items]);
</script>

<main>
  <h1>sveltefin toolchain bench</h1>
  <p>Grid state: {view.length} items (revision {refreshCount})</p>
  <button onclick={() => refreshCount++}>refresh</button>
  <MediaGrid {items} />
</main>
