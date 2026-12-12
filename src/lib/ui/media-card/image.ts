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
 * Largeurs proposées en `srcset`, du plus petit au plus grand. Le navigateur
 * choisit selon la largeur réellement affichée et le `devicePixelRatio` : un
 * mobile ne télécharge plus l'image 400×600 prévue pour le desktop.
 */
const IMAGE_WIDTHS: Record<CardShape, readonly number[]> = {
	backdrop: [320, 480, 640, 960],
	portrait: [240, 360, 480, 640],
	square: [240, 360, 480, 640]
};

/**
 * Largeur CSS occupée par une carte, par forme. Les grilles vont de deux
 * colonnes sur mobile à six sur très grand écran (MediaGridList et rangées de
 * l'accueil) : `sizes` reste volontairement large pour ne jamais sous-échantillonner.
 */
const IMAGE_SIZES_ATTRIBUTE: Record<CardShape, string> = {
	backdrop: '(min-width: 1024px) 320px, (min-width: 640px) 45vw, 90vw',
	portrait: '(min-width: 1400px) 240px, (min-width: 1024px) 20vw, (min-width: 640px) 30vw, 45vw',
	square: '(min-width: 1400px) 240px, (min-width: 1024px) 20vw, (min-width: 640px) 30vw, 45vw'
};

/** Qualité de compression demandée au serveur (la référence utilise 90). */
export const IMAGE_QUALITY = 80;

/** URL absolue de l'image. Le jeton passe par `api_key` : une balise `img` ne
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
 * `srcset` d'une carte : chaque largeur garde le ratio de la forme, et le
 * serveur renvoie une image redimensionnée à la demande.
 */
export function imageSrcSet(
	baseUrl: string,
	accessToken: string | undefined,
	image: CardImage,
	shape: CardShape
): string {
	const base = IMAGE_SIZES[shape];

	return IMAGE_WIDTHS[shape]
		.map((width) => {
			const height = Math.round((width * base.height) / base.width);
			return `${imageUrlFor(baseUrl, accessToken, image, { width, height })} ${width}w`;
		})
		.join(', ');
}

/** Attribut `sizes` correspondant à la géométrie réservée par la carte. */
export function imageSizes(shape: CardShape): string {
	return IMAGE_SIZES_ATTRIBUTE[shape];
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
	quality = IMAGE_QUALITY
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
