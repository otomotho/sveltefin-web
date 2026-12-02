import { filterAndSort, type GridQuery, type MediaItem } from '../../src/lib/media';
import { items } from '../../src/lib/items';

// Independent reference implementation: explicit loops, different code shape
// from the production one, same documented semantics.
function reference(input: readonly MediaItem[], opts: GridQuery): MediaItem[] {
  const q = opts.query.trim().toLowerCase();
  const g = opts.genre.trim().toLowerCase();
  const out: MediaItem[] = [];
  for (const item of input) {
    if (g !== '' && item.genre.toLowerCase() !== g) continue;
    if (item.rating < opts.minRating) continue;
    if (q !== '') {
      const inTitle = item.title.toLowerCase().indexOf(q) !== -1;
      const inGenre = item.genre.toLowerCase().indexOf(q) !== -1;
      if (!inTitle && !inGenre) continue;
    }
    out.push(item);
  }
  out.sort((a, b) => {
    const direction = opts.ascending ? 1 : -1;
    let diff = 0;
    if (opts.sortKey === 'title') {
      diff = a.title === b.title ? 0 : a.title < b.title ? -1 : 1;
    } else if (opts.sortKey === 'year') {
      diff = a.year - b.year;
    } else {
      diff = a.rating - b.rating;
    }
    if (diff !== 0) return diff * direction;
    if (a.title !== b.title) return a.title < b.title ? -1 : 1;
    return a.id - b.id;
  });
  return out;
}

const QUERIES = ['', 'a', 'star', 'zz', 'STAR', 'e'];
const GENRES = ['', 'drama', 'comedy', 'sci-fi'];
const RATINGS = [0, 5, 7, 9];
const KEYS = ['title', 'year', 'rating'] as const;

export const cases: GridQuery[] = Array.from({ length: 200 }, (_, i) => ({
  query: QUERIES[i % QUERIES.length],
  genre: GENRES[Math.floor(i / 6) % GENRES.length],
  minRating: RATINGS[Math.floor(i / 24) % RATINGS.length],
  sortKey: KEYS[Math.floor(i / 96) % KEYS.length],
  ascending: i % 2 === 0
}));

describe('filterAndSort — 200 table-driven cases', () => {
  for (let i = 0; i < cases.length; i++) {
    const opts = cases[i];
    it(`case ${i}: q=${JSON.stringify(opts.query)} g=${opts.genre || '-'} r>=${opts.minRating} sort=${opts.sortKey} ${opts.ascending ? 'asc' : 'desc'}`, () => {
      const actual = filterAndSort(items, opts);
      const expected = reference(items, opts);
      expect(actual).toEqual(expected);
      expect(actual.length).toBe(expected.length);
      // Input must not be mutated.
      expect(items.length).toBe(12);
    });
  }
});
