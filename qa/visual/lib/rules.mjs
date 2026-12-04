// The seven mechanical visual rules (#123, #162).
//
// The renderer collects them on the live DOM (inside the pinned Playwright
// image); the orchestrator only aggregates and prints. Identifiers are stable
// ASCII (used by `--selftest-rule` and the report), labels are the French
// wording the review expects on stdout:
//
//   écran/vue — règle — attendu/constaté

export const RULES = [
	{
		id: 'column',
		label: 'colonne',
		expected: 'les blocs principaux partagent le bord gauche du header (±1 px)'
	},
	{
		id: 'truncate',
		label: 'troncature',
		expected: 'scrollWidth ≤ clientWidth + 1 pour chaque texte visible'
	},
	{
		id: 'overflow',
		label: 'débordement',
		expected: 'document.scrollingElement.scrollWidth ≤ innerWidth'
	},
	{
		id: 'focus',
		label: 'focus',
		expected: 'outline non nul et visible sur le premier élément focusable'
	},
	{
		id: 'contrast',
		label: 'contraste',
		expected: 'ratio ≥ 4,5:1 sur les paires texte/fond principales'
	},
	{
		id: 'overlap',
		label: 'chevauchement',
		expected: 'aucun chevauchement > 1px entre éléments interactifs et badges/chips'
	},
	{
		id: 'header-align',
		label: 'alignement en-tête',
		expected: 'bord du texte de chaque en-tête aligné sur les valeurs de sa colonne (±2 px)'
	}
];

export const RULE_IDS = RULES.map((rule) => rule.id);

export function ruleById(id) {
	return RULES.find((rule) => rule.id === id) ?? null;
}

/**
 * Parse a comma-separated rule list (CLI flag or env var) and reject unknown
 * ids early: a typo must never silently disable a negative proof.
 */
export function parseRuleList(value) {
	const ids = String(value ?? '')
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean);
	const unknown = ids.filter((id) => !RULE_IDS.includes(id));
	if (unknown.length) {
		throw new Error(
			`règle inconnue : ${unknown.join(', ')} (connues : ${RULE_IDS.join(', ')})`
		);
	}
	return [...new Set(ids)];
}
