// État des sous-sections repliables du tiroir admin.
//
// Le routeur remonte `DashboardPage` à chaque navigation (`{#key}` sur le hash) :
// l'état vit donc hors du composant, sinon un clic sur un enfant refermerait la
// section qu'on vient d'ouvrir. La règle de la référence (ServerDrawerSection :
// `Collapse` + chevron) reste : replié par défaut, ouvert au clic, et ouvert
// automatiquement quand la route courante appartient à la section.

const expandedGroups = $state<Record<string, boolean>>({});

export function isGroupExpanded(id: string): boolean {
	return expandedGroups[id] === true;
}

export function setGroupExpanded(id: string, expanded: boolean): void {
	expandedGroups[id] = expanded;
}

/** Réservé aux tests : isole chaque rendu. */
export function resetDashboardNavState(): void {
	for (const id of Object.keys(expandedGroups)) delete expandedGroups[id];
}
