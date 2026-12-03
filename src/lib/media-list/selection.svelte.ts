/**
 * Sélection multiple de la vue liste.
 *
 * Le composant expose l'état (ids sélectionnés, tout/partiel/aucun) et l'API
 * d'action de masse demandée par #43. Aucune action n'est branchée ici : #43
 * fournira le `onAction` (favori, vu, playlist).
 */
import { SvelteSet } from 'svelte/reactivity';

export type MediaListSelectionState = 'all' | 'some' | 'none';
export type MediaListBulkAction = 'favorite' | 'played' | 'playlist';

export interface MediaListSelectionOptions {
	readonly onAction?: (action: MediaListBulkAction, ids: readonly string[]) => void;
}

export class MediaListSelection {
	readonly #selected = new SvelteSet<string>();
	readonly #onAction: MediaListSelectionOptions['onAction'];

	constructor(options: MediaListSelectionOptions = {}) {
		this.#onAction = options.onAction;
	}

	/** Ids sélectionnés, dans l'ordre de sélection. */
	get ids(): readonly string[] {
		return [...this.#selected];
	}

	get count(): number {
		return this.#selected.size;
	}

	get empty(): boolean {
		return this.#selected.size === 0;
	}

	isSelected(id: string): boolean {
		return this.#selected.has(id);
	}

	/** État de la sélection relativement à un ensemble d'ids affichés. */
	stateFor(ids: readonly string[]): MediaListSelectionState {
		if (ids.length === 0) return 'none';
		const selected = ids.filter((id) => this.#selected.has(id)).length;
		if (selected === 0) return 'none';
		if (selected === ids.length) return 'all';
		return 'some';
	}

	toggle(id: string, selected?: boolean): void {
		this.setSelected(id, selected ?? !this.#selected.has(id));
	}

	setSelected(id: string, selected: boolean): void {
		if (this.#selected.has(id) === selected) return;

		if (selected) this.#selected.add(id);
		else this.#selected.delete(id);
	}

	/** Remplace la sélection par `ids` (tous les items actuellement affichés). */
	selectAll(ids: readonly string[]): void {
		this.#selected.clear();
		for (const id of ids) this.#selected.add(id);
	}

	clear(): void {
		this.#selected.clear();
	}

	/**
	 * API d'action de masse : rend les ids sélectionnés et les transmet au
	 * gestionnaire fourni par #43, s'il existe.
	 */
	run(action: MediaListBulkAction): readonly string[] {
		const ids = this.ids;
		if (ids.length > 0) this.#onAction?.(action, ids);
		return ids;
	}
}

export function createMediaListSelection(
	options: MediaListSelectionOptions = {}
): MediaListSelection {
	return new MediaListSelection(options);
}
