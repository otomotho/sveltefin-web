/**
 * Préchargement de la fiche détail, lancé par le routeur **au moment du match**
 * de la route, en parallèle du téléchargement du chunk de l'écran.
 *
 * Sans lui, la fiche enchaîne trois allers-retours : chunk de l'écran → `GET
 * /Items/{id}` → image du backdrop. Le premier est fatal (il faut le code pour
 * monter l'écran) ; les deux suivants ne le sont pas : l'item peut partir avec
 * le chunk, et le backdrop avec lui dès que son tag est connu. Le hero peint
 * alors avec son image déjà en cache (LCP mesuré : 4,8 s → ~4,5 s en mobile).
 *
 * Le module reste volontairement mince : il est importé par `screens.ts`,
 * donc présent dans le bundle initial. Pas de `details/model` (12 Ko) ici —
 * la règle de sélection du backdrop est dupliquée à la lettre, et un test
 * unitaire la compare à `detailsBackdrop`.
 *
 * Échec silencieux par construction : la fiche refait sa requête normale.
 */
import type { BaseItemDto } from '#lib/api/index.js';
import {
	defaultStorage,
	getLastUsedServer,
	getServerAddress,
	readCredentials,
	type StorageLike
} from '#lib/connection/index.js';

/** Un item préchargé est périmé au-delà : la fiche refait la requête. */
const PREFETCH_MAX_AGE_MS = 30_000;

/** Mêmes largeurs que `DetailsHero` (`BACKDROP_WIDTHS`). */
const BACKDROP_WIDTHS = [640, 960, 1440, 1920] as const;
/** Même qualité que `imageUrlFor` (`IMAGE_QUALITY`). */
const IMAGE_QUALITY = 80;

interface PendingItem {
	readonly userId: string | null;
	readonly at: number;
	readonly item: Promise<BaseItemDto>;
}

const pending = new Map<string, PendingItem>();

/** Règle de `detailsBackdrop` (modèle), sans importer le module complet. */
function backdropImage(item: BaseItemDto): { id: string; type: string; tag: string } | null {
	const tag = item.BackdropImageTags?.[0];
	if (item.Id && tag) return { id: item.Id, type: 'Backdrop', tag };

	const parentTag = item.ParentBackdropImageTags?.[0];
	if (item.ParentBackdropItemId && parentTag) {
		return { id: item.ParentBackdropItemId, type: 'Backdrop', tag: parentTag };
	}

	return null;
}

/** Même URL que `imageUrlFor` : tout écart ferait une seconde requête. */
function backdropUrl(
	baseUrl: string,
	image: { id: string; type: string; tag: string },
	size: { width: number; height: number }
): string {
	const url = new URL(
		`${baseUrl.replace(/\/+$/, '')}/Items/${encodeURIComponent(image.id)}/Images/${image.type}`
	);

	url.searchParams.set('fillWidth', String(size.width));
	url.searchParams.set('fillHeight', String(size.height));
	url.searchParams.set('quality', String(IMAGE_QUALITY));
	url.searchParams.set('tag', image.tag);

	return url.toString();
}

function preloadBackdrop(baseUrl: string, item: BaseItemDto): void {
	if (typeof document === 'undefined') return;

	const image = backdropImage(item);
	if (!image) return;

	const srcset = BACKDROP_WIDTHS.map((width) => {
		const height = Math.round((width * 9) / 16);
		return `${backdropUrl(baseUrl, image, { width, height })} ${width}w`;
	}).join(', ');

	const link = document.createElement('link');
	link.rel = 'preload';
	link.as = 'image';
	link.href = backdropUrl(baseUrl, image, { width: 1440, height: 810 });
	link.setAttribute('imagesrcset', srcset);
	link.setAttribute('imagesizes', '100vw');
	link.fetchPriority = 'high';
	document.head.append(link);
}

interface ServerContext {
	readonly baseUrl: string;
	readonly token: string;
	readonly userId: string | null;
}

/**
 * Contexte minimal (adresse + jeton) plutôt qu'un client API complet : ce
 * préchargement démarre au match de la route, avant le chunk de l'écran.
 * Construire un `createJellyfinApiClient` (axios et ses ~20 domaines) doublait
 * le coût de démarrage sur un runner lent (TBT mesuré : 291 ms contre 106 ms
 * sur l'accueil, même machine).
 */
function resolveServer(storage: StorageLike | null): ServerContext | null {
	const server = getLastUsedServer(readCredentials(storage));
	const baseUrl = server ? getServerAddress(server) : undefined;
	if (!server?.AccessToken || !baseUrl) return null;

	return { baseUrl, token: server.AccessToken, userId: server.UserId ?? null };
}

/**
 * Lance la requête de l'item d'une fiche, une fois par identifiant. Appelé par
 * `ScreenHost` avant l'import de l'écran.
 */
export function prefetchDetailsItem(itemId: string, storage: StorageLike | null = defaultStorage()): void {
	if (!itemId || pending.has(itemId)) return;

	const context = resolveServer(storage);
	if (!context) return;

	const { baseUrl, token, userId } = context;
	const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
	const item = fetch(`${baseUrl}/Items/${encodeURIComponent(itemId)}${query}`, {
		headers: { Authorization: `MediaBrowser Token="${token}"` },
		credentials: 'omit'
	})
		.then((response) => (response.ok ? ((response.json() as Promise<BaseItemDto>)) : null))
		.then((loaded) => {
			if (!loaded) throw new Error('préchargement refusé');
			preloadBackdrop(baseUrl, loaded);
			return loaded;
		});

	pending.set(itemId, { userId, at: Date.now(), item });
	item.catch(() => {
		// La fiche affichera l'erreur de sa requête normale.
		if (pending.get(itemId)?.item === item) pending.delete(itemId);
	});
}

/**
 * Purge la file d'attente. Réservé aux tests : en production, un préchargement
 * ne survit jamais à la fiche qui l'a lancé (une entrée ne sert qu'une fois).
 */
export function resetDetailsPrefetch(): void {
	pending.clear();
}

/**
 * Rend la promesse préchargée si l'utilisateur correspond et si elle est
 * fraîche, puis l'oublie. `null` : la fiche fait sa requête normale.
 */
export function takeDetailsPrefetch(
	itemId: string,
	userId: string | null,
	now = Date.now()
): Promise<BaseItemDto> | null {
	const entry = pending.get(itemId);
	if (!entry) return null;

	pending.delete(itemId);
	if (entry.userId !== userId || now - entry.at > PREFETCH_MAX_AGE_MS) return null;

	return entry.item;
}
