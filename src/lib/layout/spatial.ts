// Navigation spatiale TV — géométrie pure.
//
// Reprend l'algorithme de `jellyfin-web@6d967b1`
// (`src/components/focusManager.js`, fonction `nav`) : parmi les éléments
// candidats situés dans la direction demandée, on garde le plus proche au sens
// d'une distance euclidienne où l'alignement (même ligne ou même colonne) vaut
// zéro. Le DOM et l'adapter de focus vivent dans `spatial-nav.ts` ; ce module ne
// touche à rien et se teste sur des rectangles.

export type SpatialDirection = 'up' | 'down' | 'left' | 'right';

export interface FocusRect {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

function hasArea(rect: FocusRect): boolean {
	return rect.right > rect.left && rect.bottom > rect.top;
}

function intersects(a1: number, a2: number, b1: number, b2: number): boolean {
	const firstInside = b1 >= a1 && b1 <= a2;
	const secondInside = b2 >= a1 && b2 <= a2;
	const firstContains = a1 >= b1 && a1 <= b2;
	const secondContains = a2 >= b1 && a2 <= b2;
	return firstInside || secondInside || firstContains || secondContains;
}

/**
 * Index du candidat le plus proche dans `direction`, ou `null`.
 * La source elle-même est ignorée (comparaison par identité).
 */
export function nearestInDirection(
	source: FocusRect,
	candidates: readonly FocusRect[],
	direction: SpatialDirection
): number | null {
	if (!hasArea(source)) return null;

	const sourceMidX = source.left + (source.right - source.left) / 2;
	const sourceMidY = source.top + (source.bottom - source.top) / 2;

	let nearest: number | null = null;
	let minDistance = Number.POSITIVE_INFINITY;

	for (let index = 0; index < candidates.length; index += 1) {
		const candidate = candidates[index];
		if (!candidate || candidate === source || !hasArea(candidate)) continue;

		switch (direction) {
			case 'left':
				if (candidate.left >= source.left) continue;
				if (candidate.right === source.right) continue;
				break;
			case 'right':
				if (candidate.right <= source.right) continue;
				if (candidate.left === source.left) continue;
				break;
			case 'up':
				if (candidate.top >= source.top) continue;
				if (candidate.bottom >= source.bottom) continue;
				break;
			case 'down':
				if (candidate.bottom <= source.bottom) continue;
				if (candidate.top <= source.top) continue;
				break;
		}

		const overlapX = intersects(source.left, source.right, candidate.left, candidate.right);
		const overlapY = intersects(source.top, source.bottom, candidate.top, candidate.bottom);

		const candidateMidX = candidate.left + (candidate.right - candidate.left) / 2;
		const candidateMidY = candidate.top + (candidate.bottom - candidate.top) / 2;

		let distanceX = 0;
		let distanceY = 0;

		switch (direction) {
			case 'left':
				distanceX = source.left - candidate.right;
				distanceY = overlapY ? 0 : Math.abs(sourceMidY - candidateMidY);
				break;
			case 'right':
				distanceX = candidate.left - source.right;
				distanceY = overlapY ? 0 : Math.abs(sourceMidY - candidateMidY);
				break;
			case 'up':
				distanceY = source.top - candidate.bottom;
				distanceX = overlapX ? 0 : Math.abs(sourceMidX - candidateMidX);
				break;
			case 'down':
				distanceY = candidate.top - source.bottom;
				distanceX = overlapX ? 0 : Math.abs(sourceMidX - candidateMidX);
				break;
		}

		const distance = Math.hypot(Math.max(0, distanceX), Math.max(0, distanceY));

		if (distance < minDistance) {
			minDistance = distance;
			nearest = index;
		}
	}

	return nearest;
}
