// Visual screen registry.
//
// `active` screens are rendered, validated and compared. `pending` screens are
// declared with a reason: `--list` prints them, selecting one explicitly exits
// 2, and a default run never pretends they passed.

import login from './login.mjs';
import home from './home.mjs';

const SCREENS = [login, home];

export function listScreens() {
	return SCREENS.map((screen) => ({
		id: screen.id,
		title: screen.title,
		status: screen.status,
		reason: screen.reason,
		views: screen.views?.map((view) => view.name) ?? []
	}));
}

export function getScreen(id) {
	const screen = SCREENS.find((candidate) => candidate.id === id);
	if (!screen) {
		throw new Error(`écran inconnu : ${id}. Disponibles : ${SCREENS.map((s) => s.id).join(', ')}`);
	}
	return screen;
}

export function activeScreens() {
	return SCREENS.filter((screen) => screen.status === 'active');
}
