/**
 * Store de démonstration pour le harnais : charge une bibliothèque Jellyfin et
 * expose `items`/`status`/`error`. Il vit dans `tests/` parce que le produit
 * n'a pas encore de store ; il sert d'exemple aux tests de store branchés sur
 * MSW (voir `tests/unit/library-store.test.ts`).
 */
import type {
	BaseItemDto,
	BaseItemDtoQueryResult
} from '@jellyfin/sdk/lib/generated-client/models';

export type LibraryStatus = 'idle' | 'loading' | 'ready' | 'error';

export function createLibraryStore(url: string) {
	let items = $state<BaseItemDto[]>([]);
	let status = $state<LibraryStatus>('idle');
	let error = $state<string | null>(null);

	async function load(): Promise<void> {
		status = 'loading';
		error = null;

		try {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);

			const payload = (await response.json()) as BaseItemDtoQueryResult;
			items = payload.Items ?? [];
			status = 'ready';
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			status = 'error';
		}
	}

	return {
		get items() {
			return items;
		},
		get status() {
			return status;
		},
		get error() {
			return error;
		},
		load
	};
}
