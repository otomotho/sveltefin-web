/**
 * Forme `CardShape.Auto` de `jellyfin-web@6d967b1`
 * (`components/cardbuilder/cardBuilder.js` → `setCardData`,
 * `components/images/imageLoader.js` → `getPrimaryImageAspectRatio`).
 *
 * La référence n'a qu'une forme par page : la médiane des ratios d'image des
 * items, ramenée aux ratios canoniques, puis classée (`>= 3` bannière,
 * `>= 1.33` backdrop, `> 0.8` carré, sinon portrait). Nos cartes n'ayant pas de
 * variante bannière, une bannière retombe sur la carte 16:9.
 */
import type { BaseItemDto } from '../api/index.js';
import type { CardShape } from '../ui/media-card/image.js';

/** Médiane des `PrimaryImageAspectRatio` non nuls, ou `null` sans image. */
export function medianAspectRatio(items: readonly BaseItemDto[]): number | null {
	const values = items
		.map((item) => item.PrimaryImageAspectRatio ?? 0)
		.filter((ratio) => ratio > 0)
		.sort((left, right) => left - right);

	if (values.length === 0) return null;

	const half = Math.floor(values.length / 2);
	if (values.length % 2 === 1) return values[half]!;

	return ((values[half - 1] ?? 0) + (values[half] ?? 0)) / 2;
}

/** Ramène la médiane aux ratios canoniques de la référence (poster, 16:9, carré, 4:3). */
function snapAspectRatio(ratio: number): number {
	if (Math.abs(2 / 3 - ratio) <= 0.15) return 2 / 3;
	if (Math.abs(16 / 9 - ratio) <= 0.2) return 16 / 9;
	if (Math.abs(1 - ratio) <= 0.15) return 1;
	if (Math.abs(4 / 3 - ratio) <= 0.15) return 4 / 3;

	return ratio;
}

/**
 * Forme de la grille pour une page d'items. `fallback` couvre l'absence de
 * ratio : la référence retombe alors sur `getSquareShape`.
 */
export function autoCardShape(
	items: readonly BaseItemDto[],
	fallback: CardShape = 'square'
): CardShape {
	const median = medianAspectRatio(items);
	if (median === null) return fallback;

	const ratio = snapAspectRatio(median);

	if (ratio >= 1.33) return 'backdrop';
	if (ratio > 0.8) return 'square';
	return 'portrait';
}
