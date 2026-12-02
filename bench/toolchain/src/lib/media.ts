export type MediaKind = 'movie' | 'series' | 'album';
export type SortKey = 'title' | 'year' | 'rating';

export interface MediaItem {
  id: number;
  title: string;
  year: number;
  rating: number;
  genre: string;
  kind: MediaKind;
}

export interface GridQuery {
  query: string;
  genre: string;
  minRating: number;
  sortKey: SortKey;
  ascending: boolean;
}

/**
 * Filter then sort a media list.
 *
 * Filtering: case-insensitive substring on `title` OR `genre`, optional exact
 * genre match, and `rating >= minRating`. An empty query/genre disables that
 * predicate.
 *
 * Sorting: ascending or descending on the chosen key. Title comparisons are
 * plain lexicographic (`<` / `>`), not locale-aware, so Node and Bun agree.
 * Equal keys fall back to ascending title, then ascending id, which makes the
 * ordering total and deterministic.
 */
export function filterAndSort(items: readonly MediaItem[], opts: GridQuery): MediaItem[] {
  const query = opts.query.trim().toLowerCase();
  const genre = opts.genre.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (genre !== '' && item.genre.toLowerCase() !== genre) return false;
    if (item.rating < opts.minRating) return false;
    if (query === '') return true;
    return item.title.toLowerCase().includes(query) || item.genre.toLowerCase().includes(query);
  });

  return filtered.sort((a, b) => {
    let primary = 0;
    if (opts.sortKey === 'title') {
      primary = a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
    } else if (opts.sortKey === 'year') {
      primary = a.year - b.year;
    } else {
      primary = a.rating - b.rating;
    }
    if (primary !== 0) return opts.ascending ? primary : -primary;
    if (a.title !== b.title) return a.title < b.title ? -1 : 1;
    return a.id - b.id;
  });
}
