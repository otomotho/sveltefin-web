/**
 * Image d'une carte et URL d'image Jellyfin.
 *
 * La référence (`cardBuilder`, `imageHelper`) choisit l'image selon la forme de
 * la carte et retombe sur l'image parente (série, album, bibliothèque). Les
 * dimensions demandées correspondent à la géométrie réservée par la carte :
 * l'image ne provoque donc pas de reflow.
 */
import type { BaseItemDto } from '../../api/index.js';

export type CardShape = 'backdrop' | 'portrait' | 'square';

export interface CardImage {
	readonly id: string;
	readonly type: 'Primary' | 'Backdrop' | 'Thumb' | 'Logo';
	readonly tag: string | undefined;
}

export interface ImageSize {
	readonly width: number;
	readonly height: number;
}

function primaryImage(item: BaseItemDto): CardImage | null {
	if (item.Id && item.ImageTags?.Primary) {
		return { id: item.Id, type: 'Primary', tag: item.ImageTags.Primary };
	}

	if (item.SeriesId && item.SeriesPrimaryImageTag) {
		return { id: item.SeriesId, type: 'Primary', tag: item.SeriesPrimaryImageTag };
	}

	if (item.ParentPrimaryImageItemId && item.ParentPrimaryImageTag) {
		return { id: item.ParentPrimaryImageItemId, type: 'Primary', tag: item.ParentPrimaryImageTag };
	}

	return null;
}

function backdropImage(item: BaseItemDto): CardImage | null {
	const tag = item.BackdropImageTags?.[0];
	if (item.Id && tag) return { id: item.Id, type: 'Backdrop', tag };

	const parentTag = item.ParentBackdropImageTags?.[0];
	if (item.ParentBackdropItemId && parentTag) {
		return { id: item.ParentBackdropItemId, type: 'Backdrop', tag: parentTag };
	}

	return null;
}

function thumbImage(item: BaseItemDto): CardImage | null {
	if (item.Id && item.ImageTags?.Thumb) {
		return { id: item.Id, type: 'Thumb', tag: item.ImageTags.Thumb };
	}

	return null;
}

export function cardImage(item: BaseItemDto, shape: CardShape): CardImage | null {
	if (shape === 'backdrop') {
		return backdropImage(item) ?? thumbImage(item) ?? primaryImage(item);
	}

	return primaryImage(item) ?? thumbImage(item) ?? backdropImage(item);
}

const IMAGE_SIZES: Record<CardShape, { width: number; height: number }> = {
	backdrop: { width: 320, height: 180 },
	portrait: { width: 240, height: 360 },
	square: { width: 240, height: 240 }
};

/**
 * URL absolue de l'image. Le jeton passe par `api_key` : une balise `img` ne
 * peut pas porter l'en-tête `X-Emby-Token`. La trace du harnais masque cette
 * clé (comme dans `qa/parity/lib/trace.mjs`).
 */
export function imageUrl(
	baseUrl: string,
	accessToken: string | undefined,
	image: CardImage,
	shape: CardShape
): string {
	return imageUrlFor(baseUrl, accessToken, image, IMAGE_SIZES[shape]);
}

/**
 * URL d'image pour une taille explicite (backdrop, logo, affiche d'en-tête).
 * Même construction que les cartes : `api_key` parce qu'une balise `img` ne
 * peut pas porter l'en-tête `X-Emby-Token`.
 */
export function imageUrlFor(
	baseUrl: string,
	accessToken: string | undefined,
	image: CardImage,
	size: ImageSize,
	quality = 90
): string {
	const url = new URL(
		`${baseUrl.replace(/\/+$/, '')}/Items/${encodeURIComponent(image.id)}/Images/${image.type}`
	);

	url.searchParams.set('fillWidth', String(size.width));
	url.searchParams.set('fillHeight', String(size.height));
	url.searchParams.set('quality', String(quality));
	if (image.tag) url.searchParams.set('tag', image.tag);
	if (accessToken) url.searchParams.set('api_key', accessToken);

	return url.toString();
}

/** Dimensions intrinsèques réservées (`width`/`height`), pour éviter le reflow. */
export function imageDimensions(shape: CardShape): { width: number; height: number } {
	return IMAGE_SIZES[shape];
}
