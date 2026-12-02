// Mémoire de scroll par entrée de route.
//
// Le hash routing n'a pas la restauration native de `history.scrollRestoration` pour une SPA :
// on mémorise la position au moment de quitter une route, puis on la restaure au retour
// (bouton Précédent/Suivant). Les nouvelles navigations repartent en haut de page.
export class ScrollMemory {
	private readonly positions = new Map<string, number>();

	save(key: string, position: number): void {
		if (!Number.isFinite(position) || position < 0) return;
		this.positions.set(key, position);
	}

	restore(key: string): number | undefined {
		return this.positions.get(key);
	}

	clear(): void {
		this.positions.clear();
	}

	get size(): number {
		return this.positions.size;
	}
}
