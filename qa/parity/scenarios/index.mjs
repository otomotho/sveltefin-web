// Dual-run scenario registry.
//
// `active` scenarios compare API + DOM. `pending` scenarios are declared so
// the registry stays honest about M2: running one explicitly fails with the
// reason, `--list` shows it, and `--all` skips it (never silently).

import login from './login.mjs';
import home from './home.mjs';

export const SCENARIOS = new Map([
	[login.id, login],
	[home.id, home]
]);

export function listScenarios() {
	return [...SCENARIOS.values()].map((scenario) => ({
		id: scenario.id,
		status: scenario.status,
		title: scenario.title,
		reason: scenario.reason
	}));
}

export function getScenario(id) {
	const scenario = SCENARIOS.get(id);
	if (!scenario) {
		throw new Error(`scénario inconnu : ${id}. Disponibles : ${[...SCENARIOS.keys()].join(', ')}`);
	}
	return scenario;
}
