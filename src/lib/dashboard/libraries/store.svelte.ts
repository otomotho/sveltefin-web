// Store réactif des médiathèques du dashboard.
//
// Une seule source de vérité pour la liste et les mutations (ajout, renommage,
// scan, suppression) : chaque mutation réussie recharge la liste, comme
// l'invalidation de la référence. Le brouillon d'ajout est validé localement
// avant tout appel réseau (nom non vide, chemin non vide).

import type {
	CollectionTypeOptions,
	JellyfinApiClient,
	VirtualFolderInfo
} from '#lib/api/index.js';

export type LibrariesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface LibraryDraft {
	readonly name: string;
	readonly collectionType: string;
	readonly path: string;
}

export interface LibraryDraftErrors {
	readonly name?: true;
	readonly path?: true;
}

export type AddLibraryResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly fieldErrors: LibraryDraftErrors };

export interface CreateLibrariesStoreOptions {
	readonly client: JellyfinApiClient | null;
}

export function validateLibraryDraft(draft: LibraryDraft): LibraryDraftErrors {
	const errors: { name?: true; path?: true } = {};

	if (draft.name.trim().length === 0) errors.name = true;
	if (draft.path.trim().length === 0) errors.path = true;

	return errors;
}

function hasFieldErrors(errors: LibraryDraftErrors): boolean {
	return errors.name === true || errors.path === true;
}

export class LibrariesStore {
	readonly #client: JellyfinApiClient | null;

	#status = $state.raw<LibrariesStatus>('idle');
	#items = $state.raw<readonly VirtualFolderInfo[]>([]);
	#error = $state.raw<unknown>(null);
	#actionError = $state.raw<unknown>(null);
	#busy = $state(false);

	constructor(options: CreateLibrariesStoreOptions) {
		this.#client = options.client;
	}

	get status(): LibrariesStatus {
		return this.#status;
	}

	get items(): readonly VirtualFolderInfo[] {
		return this.#items;
	}

	get error(): unknown {
		return this.#error;
	}

	/** Erreur de la dernière mutation (ajout, renommage, scan, suppression). */
	get actionError(): unknown {
		return this.#actionError;
	}

	get busy(): boolean {
		return this.#busy;
	}

	async load(): Promise<void> {
		if (!this.#client) {
			this.#status = 'error';
			this.#error = new Error('Aucun client API disponible.');
			return;
		}

		this.#status = 'loading';
		this.#error = null;

		try {
			this.#items = await this.#client.getVirtualFolders();
			this.#status = 'ready';
		} catch (error) {
			this.#error = error;
			this.#status = 'error';
		}
	}

	async add(draft: LibraryDraft): Promise<AddLibraryResult> {
		const fieldErrors = validateLibraryDraft(draft);
		if (hasFieldErrors(fieldErrors)) return { ok: false, fieldErrors };

		const name = draft.name.trim();
		const path = draft.path.trim();

		const ok = await this.#mutate(async (client) => {
			await client.addVirtualFolder({
				name,
				// Un type vide correspond à une médiathèque mixte : la référence
				// envoie `null` pour `mixed`, ce qui revient à omettre le paramètre.
				collectionType: draft.collectionType
					? (draft.collectionType as CollectionTypeOptions)
					: undefined,
				paths: [path],
				refreshLibrary: true,
				options: {}
			});
		});

		return ok ? { ok: true } : { ok: false, fieldErrors: {} };
	}

	async remove(name: string): Promise<boolean> {
		if (name.trim().length === 0) return false;

		return this.#mutate((client) =>
			client.removeVirtualFolder({ name: name.trim(), refreshLibrary: true })
		);
	}

	async rename(name: string, newName: string): Promise<boolean> {
		if (name.trim().length === 0 || newName.trim().length === 0) return false;

		return this.#mutate((client) =>
			client.renameVirtualFolder({
				name: name.trim(),
				newName: newName.trim(),
				refreshLibrary: true
			})
		);
	}

	async scan(itemId: string | null | undefined): Promise<boolean> {
		if (!itemId) return false;

		return this.#mutate((client) => client.scanLibrary(itemId));
	}

	/** Exécute une mutation puis recharge la liste ; l'erreur reste dans `actionError`. */
	async #mutate(action: (client: JellyfinApiClient) => Promise<void>): Promise<boolean> {
		if (!this.#client) {
			this.#actionError = new Error('Aucun client API disponible.');
			return false;
		}

		this.#busy = true;
		this.#actionError = null;

		try {
			await action(this.#client);
			await this.load();
			return true;
		} catch (error) {
			this.#actionError = error;
			return false;
		} finally {
			this.#busy = false;
		}
	}
}

export function createLibrariesStore(options: CreateLibrariesStoreOptions): LibrariesStore {
	return new LibrariesStore(options);
}
