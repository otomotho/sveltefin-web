/**
 * Images d'un élément dans l'éditeur de métadonnées (#59).
 *
 * La référence sépare les images « standard » (affiche, logo, bandeau…) des
 * fonds (`Backdrop`), qui se réordonnent. Même découpage ici, sans traitement
 * des chapitres ni des captures (jamais édités par cet écran).
 */
import type { ImageInfo } from '#lib/api/index.js';

export interface EditorImage {
	readonly info: ImageInfo;
	/** Index dans la liste complète du serveur (sert à `deleteItemImage`). */
	readonly index: number;
}

export interface SplitImages {
	readonly standard: EditorImage[];
	readonly backdrops: EditorImage[];
}

export function splitImages(infos: readonly ImageInfo[]): SplitImages {
	const standard: EditorImage[] = [];
	const backdrops: EditorImage[] = [];

	infos.forEach((info, index) => {
		const type = info.ImageType;
		if (type === 'Backdrop') backdrops.push({ info, index });
		else if (type !== 'Chapter') standard.push({ info, index });
	});

	backdrops.sort((left, right) => (left.info.ImageIndex ?? 0) - (right.info.ImageIndex ?? 0));

	return { standard, backdrops };
}

export interface ImageUrlOptions {
	readonly baseUrl: string;
	readonly accessToken: string | undefined;
	readonly itemId: string;
	readonly type: string;
	readonly index?: number;
	readonly width: number;
	readonly height: number;
	/** Incrémenté après une mutation : force le navigateur à recharger. */
	readonly revision: number;
}

/** URL absolue d'une image d'élément (le jeton passe par `api_key`, comme les cartes). */
export function editorImageUrl(options: ImageUrlOptions): string {
	const url = new URL(
		`${options.baseUrl.replace(/\/+$/, '')}/Items/${encodeURIComponent(options.itemId)}/Images/${encodeURIComponent(options.type)}${options.index === undefined ? '' : `/${options.index}`}`
	);

	url.searchParams.set('fillWidth', String(options.width));
	url.searchParams.set('fillHeight', String(options.height));
	url.searchParams.set('quality', '90');
	url.searchParams.set('v', String(options.revision));
	if (options.accessToken) url.searchParams.set('api_key', options.accessToken);

	return url.toString();
}
