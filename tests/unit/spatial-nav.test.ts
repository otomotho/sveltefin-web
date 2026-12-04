import { describe, expect, it } from 'bun:test';

import { nearestInDirection, type FocusRect } from '#lib/layout/spatial.js';

function rect(left: number, top: number, width = 100, height = 100): FocusRect {
	return { left, top, right: left + width, bottom: top + height };
}

/** Grille 3 × 3 : 100 px de côté, gouttière de 20 px. */
function grid(): FocusRect[] {
	const cells: FocusRect[] = [];
	for (let row = 0; row < 3; row += 1) {
		for (let column = 0; column < 3; column += 1) {
			cells.push(rect(column * 120, row * 120));
		}
	}
	return cells;
}

describe('navigation spatiale — géométrie', () => {
	it('trouve la case voisine dans chaque direction', () => {
		const cells = grid();
		const center = 4;

		expect(nearestInDirection(cells[center], cells, 'left')).toBe(3);
		expect(nearestInDirection(cells[center], cells, 'right')).toBe(5);
		expect(nearestInDirection(cells[center], cells, 'up')).toBe(1);
		expect(nearestInDirection(cells[center], cells, 'down')).toBe(7);
	});

	it('ne propose jamais une case qui n’est pas dans la direction demandée', () => {
		const cells = grid();

		expect(nearestInDirection(cells[0], cells, 'left')).toBeNull();
		expect(nearestInDirection(cells[0], cells, 'up')).toBeNull();
		expect(nearestInDirection(cells[8], cells, 'right')).toBeNull();
		expect(nearestInDirection(cells[8], cells, 'down')).toBeNull();
	});

	it('préfère l’alignement sur la même ligne ou colonne à une diagonale', () => {
		const source = rect(0, 100);
		const candidates = [
			rect(120, 100), // voisin direct, aligné
			rect(130, 40), // plus proche en distance euclidienne brute, mais décalé
			rect(120, 400)
		];

		expect(nearestInDirection(source, candidates, 'right')).toBe(0);
	});

	it('ignore la source et les rectangles vides', () => {
		const source = rect(0, 0);
		const empty: FocusRect = { left: 120, top: 0, right: 120, bottom: 0 };
		const real = rect(240, 0);

		expect(nearestInDirection(source, [source, empty, real], 'right')).toBe(2);
	});

	it('tolère un léger chevauchement vertical entre deux rangées', () => {
		const source = rect(0, 0, 100, 100);
		const candidates = [rect(120, 10), rect(120, 200)];

		expect(nearestInDirection(source, candidates, 'right')).toBe(0);
	});
});
