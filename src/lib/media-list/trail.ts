/**
 * Fil d'Ariane d'un dossier, construit en remontant la chaîne `ParentId`.
 *
 * Les noms seuls sont conservés : `Path` n'est jamais lu ni affiché. Une erreur
 * sur un ancêtre (dossier supprimé, permission) arrête la remontée sans casser
 * le fil déjà construit.
 */
import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';

export interface FolderCrumb {
	readonly id: string;
	readonly name: string;
}

const MAX_DEPTH = 64;

export async function fetchFolderTrail(
	client: Pick<JellyfinApiClient, 'getItem'>,
	userId: string,
	item: BaseItemDto
): Promise<FolderCrumb[]> {
	const crumbs: FolderCrumb[] = [];
	const seen = new Set<string>();
	let current: BaseItemDto | null = item;

	while (current?.Id && !seen.has(current.Id) && crumbs.length < MAX_DEPTH) {
		seen.add(current.Id);
		crumbs.unshift({ id: current.Id, name: current.Name ?? current.Id });

		const parentId = current.ParentId;
		if (!parentId || seen.has(parentId)) break;

		try {
			current = await client.getItem(parentId, { userId });
		} catch {
			break;
		}
	}

	return crumbs;
}
