<script lang="ts">
  import { filterAndSort, type MediaItem, type SortKey } from './media';

  let { items }: { items: readonly MediaItem[] } = $props();

  let query = $state('');
  let genre = $state('');
  let minRating = $state(0);
  let sortKey = $state<SortKey>('title');
  let ascending = $state(true);

  const visible = $derived(filterAndSort(items, { query, genre, minRating, sortKey, ascending }));

  function cycleSort(): void {
    sortKey = sortKey === 'title' ? 'rating' : sortKey === 'rating' ? 'year' : 'title';
    ascending = !ascending;
  }
</script>

<section aria-label="media grid">
  <input aria-label="filter" placeholder="filter" bind:value={query} />
  <select aria-label="genre" bind:value={genre}>
    <option value="">all genres</option>
    <option value="action">action</option>
    <option value="comedy">comedy</option>
    <option value="drama">drama</option>
    <option value="sci-fi">sci-fi</option>
  </select>
  <input aria-label="min rating" type="number" min="0" max="10" step="0.5" bind:value={minRating} />
  <button onclick={cycleSort}>sort: {sortKey} {ascending ? 'asc' : 'desc'}</button>
  <p data-testid="count">{visible.length} of {items.length}</p>
  <ul data-testid="grid">
    {#each visible as item (item.id)}
      <li data-testid="card">{item.title} ({item.year}) {item.rating} {item.genre}</li>
    {/each}
  </ul>
</section>
