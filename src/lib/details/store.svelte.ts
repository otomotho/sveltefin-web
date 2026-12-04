/**
 * État de la page détails : item, sections par type, favori et vu.
 *
 * L'item est chargé en une requête ; les sections partent ensuite en parallèle
 * et échouent indépendamment (une section vide ou en erreur ne casse pas la
 * page). Les écritures favori/vu sont optimistes : l'état bascule tout de suite,
 * puis revient en arrière si le serveur refuse.
 */
import type {
	BaseItemDto,
	ImageType,
	ItemFields,
	JellyfinApiClient,
	PlaylistDto
} from '../api/index.js';
import { ApiRequestError } from '../api/index.js';
import type { UserDataStore } from '../userdata/store.svelte.js';
import {
	detailsKind,
	detailsSections,
	type DetailsSectionKind,
	type DetailsSectionSpec
} from './model.js';

export type DetailsApi = Pick<
	JellyfinApiClient,
	| 'getItem'
	| 'getItems'
	| 'getNextUp'
	| 'getSimilarItems'
	| 'getSeasons'
	| 'getEpisodes'
	| 'getLocalTrailers'
	| 'getCollections'
	| 'addToCollection'
	| 'removeFromCollection'
	| 'getPlaylistItems'
	| 'getPlaylistUser'
	| 'getPlaylist'
	| 'updatePlaylist'
	| 'deletePlaylist'
	| 'removeFromPlaylist'
	| 'movePlaylistItem'
	| 'setFavorite'
	| 'setPlayed'
	| 'updateUserItemRating'
>;

export type DetailsStatus = 'idle' | 'loading' | 'ready' | 'error';
export type CollectionsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';
export type DetailsSectionStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface DetailsSectionState {
	readonly key: string;
	readonly spec: DetailsSectionSpec;
	readonly status: DetailsSectionStatus;
	readonly items: readonly BaseItemDto[];
	readonly error: unknown;
}

export interface CreateDetailsStoreOptions {
	readonly client: DetailsApi | null;
	readonly userId: string | null;
	readonly itemId: string;
	/**
	 * Store partagé des actions (#43) : quand il est fourni, favori/vu/note
	 * sont lus et écrits là, comme les cartes et l'OSD.
	 */
	readonly userData?: UserDataStore | null;
	/** Horloge injectable pour `datePlayed` (tests). */
	readonly now?: () => Date;
}

/** `renderChildren` de la référence pour les saisons (`MediaSourceCount` inclus). */
const SEASON_FIELDS: ItemFields[] = [
	'ItemCounts',
	'PrimaryImageAspectRatio',
	'CanDelete',
	'MediaSourceCount'
];

/** Épisodes d'une saison : les champs des saisons, plus le synopsis. */
const EPISODE_FIELDS: ItemFields[] = [...SEASON_FIELDS, 'Overview'];

const SECTION_FIELDS: ItemFields[] = [
	'ItemCounts',
	'PrimaryImageAspectRatio',
	'CanDelete',
	'Overview'
];

/** `renderChildren` : mêmes champs que la référence pour les enfants d'une collection. */
const CHILDREN_FIELDS: ItemFields[] = [
	'ItemCounts',
	'PrimaryImageAspectRatio',
	'CanDelete',
	'MediaSourceCount'
];

/**
 * Éléments d'une playlist : les champs de `playlistViewer.js` de la référence
 * (`Fields=PrimaryImageAspectRatio,MediaSourceCount,Chapters,Trickplay`).
 */
const PLAYLIST_FIELDS: ItemFields[] = [
	'PrimaryImageAspectRatio',
	'MediaSourceCount',
	'Chapters',
	'Trickplay'
];

const PLAYLIST_IMAGE_TYPES: ImageType[] = ['Primary', 'Backdrop', 'Banner', 'Thumb'];
function withStatus(
	sections: readonly DetailsSectionState[],
	index: number,
	patch: Partial<Omit<DetailsSectionState, 'key' | 'spec'>>
): DetailsSectionState[] {
	return sections.map((section, current) =>
		current === index ? { ...section, ...patch } : section
	);
}

export class DetailsStore {
	readonly #client: DetailsApi | null;
	readonly #userId: string | null;
	readonly #itemId: string;
	readonly #now: () => Date;
	readonly #userData: UserDataStore | null;

	#status = $state.raw<DetailsStatus>('idle');
	#error = $state.raw<unknown>(null);
	#item = $state.raw<BaseItemDto | null>(null);
	#sections = $state.raw<DetailsSectionState[]>([]);
	#favorite = $state(false);
	#played = $state(false);
	#likes = $state.raw<boolean | null>(null);
	#actionError = $state.raw<unknown>(null);
	#actionPending = $state(false);
	#collections = $state.raw<BaseItemDto[]>([]);
	#collectionsStatus = $state.raw<CollectionsStatus>('idle');
	#collectionsError = $state.raw<unknown>(null);
	#addPending = $state(false);
	#addedCollectionIds = $state.raw<string[]>([]);
	#removingIds = $state.raw<string[]>([]);
	#playlistCanEdit = $state(false);
	#playlistOpenAccess = $state(false);
	#playlistOrderError = $state(false);
	#playlistDeleted = $state(false);
	#playlistPending = $state(false);
	#loadPromise: Promise<void> | null = null;
	#collectionsPromise: Promise<void> | null = null;

	constructor(options: CreateDetailsStoreOptions) {
		this.#client = options.client;
		this.#userId = options.userId;
		this.#itemId = options.itemId;
		this.#userData = options.userData ?? null;
		// Horloge injectable, jamais un état réactif.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.#now = options.now ?? (() => new Date());
	}

	get status(): DetailsStatus {
		return this.#status;
	}

	get error(): unknown {
		return this.#error;
	}

	get item(): BaseItemDto | null {
		return this.#item;
	}

	get sections(): readonly DetailsSectionState[] {
		return this.#sections;
	}

	get favorite(): boolean {
		return this.#sharedSnapshot()?.IsFavorite ?? this.#favorite;
	}

	get played(): boolean {
		return this.#sharedSnapshot()?.Played ?? this.#played;
	}

	/** Note utilisateur : `true` aime, `false` n'aime pas, `null` aucune note. */
	get likes(): boolean | null {
		const snapshot = this.#sharedSnapshot();
		return snapshot ? snapshot.Likes : this.#likes;
	}

	get actionError(): unknown {
		return this.#actionError;
	}

	get actionPending(): boolean {
		return this.#actionPending || (this.#userData?.isPending(this.#itemId) ?? false);
	}

	#sharedSnapshot(): ReturnType<UserDataStore['snapshot']> | null {
		if (!this.#userData) return null;
		return this.#userData.snapshot(this.#item ?? { Id: this.#itemId });
	}

	get collections(): readonly BaseItemDto[] {
		return this.#collections;
	}

	get collectionsStatus(): CollectionsStatus {
		return this.#collectionsStatus;
	}

	get collectionsError(): unknown {
		return this.#collectionsError;
	}

	get addPending(): boolean {
		return this.#addPending;
	}

	get addedCollectionIds(): readonly string[] {
		return this.#addedCollectionIds;
	}

	get removingIds(): readonly string[] {
		return this.#removingIds;
	}

	/** L'utilisateur courant peut modifier l'ordre et le contenu. */
	get playlistCanEdit(): boolean {
		return this.#playlistCanEdit;
	}

	/** Visibilité publique lue à l'ouverture de l'éditeur. */
	get playlistOpenAccess(): boolean {
		return this.#playlistOpenAccess;
	}

	/** Un réordonnancement ou un retrait a échoué : l'ordre a été restauré. */
	get playlistOrderError(): boolean {
		return this.#playlistOrderError;
	}

	get playlistDeleted(): boolean {
		return this.#playlistDeleted;
	}

	get playlistPending(): boolean {
		return this.#playlistPending;
	}

	/**
	 * Reflète localement un renommage déjà écrit par le dialogue d'édition
	 * (le serveur a répondu : pas de second appel).
	 */
	applyPlaylistDetails(name?: string, isPublic?: boolean): void {
		if (this.#item && name !== undefined) {
			this.#item = { ...this.#item, Name: name };
		}
		if (isPublic !== undefined) this.#playlistOpenAccess = isPublic;
	}

	#playlistSectionIndex(): number {
		return this.#sections.findIndex((section) => section.spec.kind === 'playlistItems');
	}

	/** Charge les permissions d'édition (`CanEdit`) de la playlist. */
	async loadPlaylistPermissions(): Promise<void> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		const userId = this.#userId;
		if (!client || !playlistId || !userId) {
			this.#playlistCanEdit = false;
			return;
		}

		try {
			const permissions = await client.getPlaylistUser(playlistId, userId);
			this.#playlistCanEdit = permissions.CanEdit === true;
		} catch {
			// Pas d'accès (404) : lecture seule, comme la référence.
			this.#playlistCanEdit = false;
		}
	}

	/** Charge la visibilité publique et les partages pour le dialogue d'édition. */
	async loadPlaylistDetails(): Promise<PlaylistDto | null> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		if (!client || !playlistId) return null;

		try {
			const details = await client.getPlaylist(playlistId);
			this.#playlistOpenAccess = details.OpenAccess === true;
			return details;
		} catch (caught) {
			this.#actionError = caught;
			return null;
		}
	}

	/**
	 * Réordonnancement optimiste. L'ordre local change tout de suite ; si le
	 * serveur refuse, l'ordre d'origine est restauré et un message est exposé.
	 * `playlistItemId` est l'identifiant d'entrée du serveur, jamais un index.
	 */
	async movePlaylistItem(playlistItemId: string, newIndex: number): Promise<void> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		const index = this.#playlistSectionIndex();
		const section = index < 0 ? undefined : this.#sections[index];
		if (!client || !playlistId || !section || !this.#playlistCanEdit || this.#playlistPending) {
			return;
		}

		const from = section.items.findIndex((item) => item.PlaylistItemId === playlistItemId);
		if (from < 0) return;

		const target = Math.max(0, Math.min(newIndex, section.items.length - 1));
		if (target === from) return;

		const previous = section.items;
		const next = [...previous];
		const [moved] = next.splice(from, 1);
		next.splice(target, 0, moved!);
		this.#sections = withStatus(this.#sections, index, { items: next });
		this.#playlistOrderError = false;
		this.#playlistPending = true;

		try {
			await client.movePlaylistItem(playlistId, playlistItemId, target);
		} catch (caught) {
			this.#sections = withStatus(this.#sections, index, { items: previous });
			this.#playlistOrderError = true;
			this.#actionError = caught;
		} finally {
			this.#playlistPending = false;
		}
	}

	/**
	 * Retrait optimiste d'une ligne, par `PlaylistItemId`. En cas d'échec, la
	 * ligne reprend sa place d'origine (pas en fin de liste).
	 */
	async removePlaylistItem(playlistItemId: string): Promise<void> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		const index = this.#playlistSectionIndex();
		const section = index < 0 ? undefined : this.#sections[index];
		if (!client || !playlistId || !section || !this.#playlistCanEdit || this.#playlistPending) {
			return;
		}

		const originalIndex = section.items.findIndex((item) => item.PlaylistItemId === playlistItemId);
		const item = originalIndex < 0 ? undefined : section.items[originalIndex];
		if (!item) return;

		const previous = section.items;
		this.#sections = withStatus(this.#sections, index, {
			items: previous.filter((candidate) => candidate.PlaylistItemId !== playlistItemId)
		});
		this.#playlistOrderError = false;
		this.#playlistPending = true;

		try {
			await client.removeFromPlaylist(playlistId, [playlistItemId]);
		} catch (caught) {
			const current = this.#sections[index];
			if (
				current &&
				!current.items.some((candidate) => candidate.PlaylistItemId === playlistItemId)
			) {
				const restored = [...current.items];
				restored.splice(Math.min(originalIndex, restored.length), 0, item);
				this.#sections = withStatus(this.#sections, index, { items: restored });
			}
			this.#playlistOrderError = true;
			this.#actionError = caught;
		} finally {
			this.#playlistPending = false;
		}
	}

	/**
	 * Renomme la playlist et change sa visibilité. Un nom vide est refusé sans
	 * appel serveur, comme le dialogue de la référence.
	 */
	async updatePlaylistDetails(input: { name?: string; isPublic?: boolean }): Promise<boolean> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		if (!client || !playlistId) return false;

		const name = input.name?.trim();
		if (input.name !== undefined && !name) return false;

		this.#playlistPending = true;
		this.#actionError = null;
		try {
			await client.updatePlaylist(playlistId, {
				...(name !== undefined ? { name } : {}),
				...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {})
			});
			if (name !== undefined && this.#item) {
				this.#item = { ...this.#item, Name: name };
				this.#playlistOpenAccess = input.isPublic ?? this.#playlistOpenAccess;
			} else if (input.isPublic !== undefined) {
				this.#playlistOpenAccess = input.isPublic;
			}
			return true;
		} catch (caught) {
			this.#actionError = caught;
			return false;
		} finally {
			this.#playlistPending = false;
		}
	}

	/** Supprime la playlist (`DELETE /Items/{id}`), comme `deleteHelper`. */
	async deletePlaylist(): Promise<boolean> {
		const client = this.#client;
		const playlistId = this.#item?.Id;
		if (!client || !playlistId) return false;

		this.#playlistPending = true;
		this.#actionError = null;
		try {
			await client.deletePlaylist(playlistId);
			this.#playlistDeleted = true;
			return true;
		} catch (caught) {
			this.#actionError = caught;
			return false;
		} finally {
			this.#playlistPending = false;
		}
	}

	isCollectionAdded(collectionId: string): boolean {
		return this.#addedCollectionIds.includes(collectionId);
	}

	/** Charge les collections du menu d'ajout, une seule fois par page. */
	async loadCollections(): Promise<void> {
		if (this.#collectionsPromise) return this.#collectionsPromise;
		this.#collectionsPromise = this.#loadCollectionsOnce().finally(() => {
			this.#collectionsPromise = null;
		});
		return this.#collectionsPromise;
	}

	/**
	 * Ajout optimiste : la collection passe à « ajoutée » immédiatement, puis
	 * revient à son état précédent si le serveur refuse.
	 */
	async addToCollection(collectionId: string): Promise<void> {
		const client = this.#client;
		const item = this.#item;
		if (!client || !item?.Id || this.#addPending) return;
		if (this.isCollectionAdded(collectionId)) return;

		const previous = this.#addedCollectionIds;
		this.#addedCollectionIds = [...previous, collectionId];
		this.#actionError = null;
		this.#addPending = true;

		try {
			await client.addToCollection(collectionId, [item.Id]);
		} catch (caught) {
			this.#addedCollectionIds = previous;
			this.#actionError = caught;
		} finally {
			this.#addPending = false;
		}
	}

	/**
	 * Retrait optimiste : l'item quitte la section `children` immédiatement,
	 * puis reprend sa place d'origine (pas en fin de liste) si le serveur refuse.
	 */
	async removeFromCollection(itemId: string): Promise<void> {
		const client = this.#client;
		const collection = this.#item;
		const index = this.#sections.findIndex((section) => section.spec.kind === 'children');
		const section = index < 0 ? undefined : this.#sections[index];
		const item = section?.items.find((candidate) => candidate.Id === itemId);
		if (!client || !collection?.Id || !section || !item) return;

		const originalIndex = section.items.findIndex((candidate) => candidate.Id === itemId);
		const previousItems = section.items;
		this.#sections = withStatus(this.#sections, index, {
			items: previousItems.filter((candidate) => candidate.Id !== itemId)
		});
		this.#removingIds = [...this.#removingIds, itemId];
		this.#actionError = null;

		try {
			await client.removeFromCollection(collection.Id, [itemId]);
		} catch (caught) {
			// Relire la section : un autre retrait a pu aboutir entre-temps.
			const current = this.#sections[index];
			if (current && !current.items.some((candidate) => candidate.Id === itemId)) {
				const restored = [...current.items];
				restored.splice(Math.min(originalIndex, restored.length), 0, item);
				this.#sections = withStatus(this.#sections, index, { items: restored });
			}
			this.#actionError = caught;
		} finally {
			this.#removingIds = this.#removingIds.filter((id) => id !== itemId);
		}
	}

	async load(): Promise<void> {
		if (this.#loadPromise) return this.#loadPromise;
		this.#loadPromise = this.#load().finally(() => {
			this.#loadPromise = null;
		});
		return this.#loadPromise;
	}

	async retry(): Promise<void> {
		this.#status = 'idle';
		await this.load();
	}

	async retrySection(key: string): Promise<void> {
		const index = this.#sections.findIndex((section) => section.key === key);
		if (index < 0) return;

		await this.#loadSection(index);
	}

	async toggleFavorite(): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		const item = this.#item;
		if (!client || !userId || !item || this.#actionPending) return;

		if (this.#userData?.interactive) {
			this.#actionError = null;
			// L'erreur est portée par le store partagé (bandeau commun aux cartes).
			this.#actionError = null;
			await this.#userData.toggleFavorite(item);
			return;
		}

		const previous = this.#favorite;
		const next = !previous;
		this.#favorite = next;
		this.#actionError = null;
		this.#actionPending = true;

		try {
			const result = await client.setFavorite(item.Id ?? this.#itemId, userId, next);
			this.#favorite = result.IsFavorite ?? next;
		} catch (caught) {
			this.#favorite = previous;
			this.#actionError = caught;
		} finally {
			this.#actionPending = false;
		}
	}

	async togglePlayed(): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		const item = this.#item;
		if (!client || !userId || !item || this.#actionPending) return;

		if (this.#userData?.interactive) {
			this.#actionError = null;
			this.#actionError = null;
			await this.#userData.togglePlayed(item);
			return;
		}

		const previous = this.#played;
		const next = !previous;
		this.#played = next;
		this.#actionError = null;
		this.#actionPending = true;

		try {
			const result = await client.setPlayed(
				item.Id ?? this.#itemId,
				userId,
				next,
				next ? this.#now().toISOString() : undefined
			);
			this.#played = result.Played ?? next;
		} catch (caught) {
			this.#played = previous;
			this.#actionError = caught;
		} finally {
			this.#actionPending = false;
		}
	}

	/**
	 * Note utilisateur (like/dislike). Cliquer à nouveau la même note la retire,
	 * comme le filtre `Likes` de la référence (`null` = aucune note).
	 */
	async toggleRating(likes: boolean): Promise<void> {
		await this.setRating(this.likes === likes ? null : likes);
	}

	async setRating(likes: boolean | null): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;
		const item = this.#item;
		if (!client || !userId || !item || this.#actionPending) return;

		if (this.#userData?.interactive) {
			this.#actionError = null;
			this.#actionError = null;
			await this.#userData.setRating(item, likes);
			return;
		}

		const previous = this.#likes;
		this.#likes = likes;
		this.#actionError = null;
		this.#actionPending = true;

		try {
			const result = await client.updateUserItemRating(item.Id ?? this.#itemId, userId, likes);
			this.#likes = result.Likes ?? likes;
		} catch (caught) {
			this.#likes = previous;
			this.#actionError = caught;
		} finally {
			this.#actionPending = false;
		}
	}

	async #load(): Promise<void> {
		const client = this.#client;
		const userId = this.#userId;

		if (!client || !userId || !this.#itemId) {
			this.#status = 'error';
			this.#error = null;
			this.#sections = [];
			return;
		}

		this.#status = 'loading';
		this.#error = null;
		this.#item = null;
		this.#sections = [];
		this.#playlistCanEdit = false;
		this.#playlistOpenAccess = false;
		this.#playlistOrderError = false;
		this.#playlistDeleted = false;

		let item: BaseItemDto;
		try {
			item = await client.getItem(this.#itemId, { userId });
		} catch (caught) {
			this.#status = 'error';
			this.#error = caught;
			return;
		}

		this.#item = item;
		this.#favorite = item.UserData?.IsFavorite === true;
		this.#played = item.UserData?.Played === true;
		this.#likes = typeof item.UserData?.Likes === 'boolean' ? item.UserData.Likes : null;

		const specs = detailsSections(item);
		this.#sections = specs.map((spec, index) => ({
			key: `${index}:${spec.id}`,
			spec,
			status: 'idle',
			items: [],
			error: null
		}));

		await Promise.all([
			...specs.map((_, index) => this.#loadSection(index)),
			// Une playlist éditable n'affiche la poignée et les boutons qu'une fois
			// les permissions connues ; la lecture reste possible en cas d'échec.
			...(detailsKind(item) === 'playlist' ? [this.loadPlaylistPermissions()] : [])
		]);
		this.#status = 'ready';
	}

	async #loadSection(index: number): Promise<void> {
		const client = this.#client;
		const item = this.#item;
		const section = this.#sections[index];
		const userId = this.#userId;
		if (!client || !item || !section || !userId) return;

		this.#sections = withStatus(this.#sections, index, {
			status: 'loading',
			error: null
		});

		try {
			const items = await this.#fetchSection(client, item, userId, section.spec.kind);
			this.#sections = withStatus(this.#sections, index, { status: 'ready', items });
		} catch (caught) {
			this.#sections = withStatus(this.#sections, index, {
				status: 'error',
				error: caught
			});
		}
	}

	async #fetchSection(
		client: DetailsApi,
		item: BaseItemDto,
		userId: string,
		kind: DetailsSectionKind
	): Promise<BaseItemDto[]> {
		switch (kind) {
			case 'trailers':
				if ((item.LocalTrailerCount ?? 0) === 0 && !item.RemoteTrailers?.length) return [];
				return client.getLocalTrailers(item.Id ?? this.#itemId, { userId });
			case 'similar':
				return (
					(
						await client.getSimilarItems(item.Id ?? this.#itemId, {
							userId,
							limit: 12,
							fields: ['PrimaryImageAspectRatio', 'CanDelete']
						})
					).Items ?? []
				);
			case 'seasons':
				return (
					(
						await client.getSeasons(item.Id ?? this.#itemId, {
							userId,
							fields: SEASON_FIELDS
						})
					).Items ?? []
				);
			case 'nextup':
				return (
					(
						await client.getNextUp({
							seriesId: item.Id ?? this.#itemId,
							userId,
							limit: 24,
							fields: ['PrimaryImageAspectRatio']
						})
					).Items ?? []
				);
			case 'episodes': {
				const seriesId = item.SeriesId;
				const seasonId = item.Type === 'Season' ? item.Id : item.SeasonId;
				if (!seriesId) return [];
				return (
					(
						await client.getEpisodes(seriesId, {
							userId,
							seasonId: seasonId ?? undefined,
							fields: EPISODE_FIELDS
						})
					).Items ?? []
				);
			}
			case 'tracks':
				return (
					(
						await client.getItems({
							userId,
							parentId: item.Id ?? this.#itemId,
							sortBy: ['ParentIndexNumber', 'IndexNumber', 'SortName'],
							fields: SECTION_FIELDS
						})
					).Items ?? []
				);
			case 'filmography':
				return (
					(
						await client.getItems({
							userId,
							personIds: [item.Id ?? this.#itemId],
							recursive: true,
							includeItemTypes: ['Movie', 'Series'],
							sortBy: ['PremiereDate', 'ProductionYear', 'SortName'],
							sortOrder: ['Descending'],
							limit: 24,
							fields: ['PrimaryImageAspectRatio']
						})
					).Items ?? []
				);
			case 'children':
				// `renderChildren` ne force pas de tri pour un BoxSet : l'ordre
				// renvoyé par le serveur (ordre d'ajout dans la collection) est
				// celui que montre la référence.
				return (
					(
						await client.getItems({
							userId,
							parentId: item.Id ?? this.#itemId,
							fields: CHILDREN_FIELDS
						})
					).Items ?? []
				);
			case 'playlistItems':
				// La playlist garde elle aussi l'ordre du serveur.
				return (
					(
						await client.getPlaylistItems(item.Id ?? this.#itemId, {
							userId,
							fields: PLAYLIST_FIELDS,
							enableImageTypes: PLAYLIST_IMAGE_TYPES
						})
					).Items ?? []
				);
		}
	}

	async #loadCollectionsOnce(): Promise<void> {
		const client = this.#client;
		if (!client) {
			this.#collectionsStatus = 'empty';
			this.#collections = [];
			return;
		}
		if (this.#collectionsStatus === 'ready' || this.#collectionsStatus === 'empty') return;

		this.#collectionsStatus = 'loading';
		this.#collectionsError = null;

		try {
			const result = await client.getCollections();
			const items = result.Items ?? [];
			this.#collections = items;
			this.#collectionsStatus = items.length > 0 ? 'ready' : 'empty';
		} catch (caught) {
			this.#collections = [];
			this.#collectionsStatus = 'error';
			this.#collectionsError = caught;
		}
	}
}

export function createDetailsStore(options: CreateDetailsStoreOptions): DetailsStore {
	return new DetailsStore(options);
}

/** Convertit un échec de chargement en `ApiRequestError` lisible par `ErrorState`. */
export function detailsError(error: unknown, itemId: string): unknown {
	return error ?? new ApiRequestError('notFound', `/Items/${itemId}`);
}
