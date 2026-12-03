/**
 * Lecture d'un comics CBZ (issue 118).
 *
 * Un CBZ est un ZIP de pages image, sans manifeste : on réutilise le parseur
 * ZIP de `zip.ts` (aucune dépendance nouvelle) et on lit les pages à la
 * demande. Les images ne sont jamais injectées comme HTML : le lecteur les
 * place dans une iframe `sandbox` sans `allow-scripts`, avec une CSP qui coupe
 * le réseau. Le nom des fichiers n'est jamais rendu.
 */
import {
	ZipError,
	readZipEntries,
	readZipEntryData,
	type ZipEntry
} from './zip.js';

export interface ComicPage {
	readonly url: string;
	readonly mediaType: string;
	readonly bytes: Uint8Array;
	/** Dimensions lues dans l'en-tête du fichier, quand le format le permet. */
	readonly width: number | null;
	readonly height: number | null;
}

const IMAGE_TYPES: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	jpe: 'image/jpeg',
	jfif: 'image/jpeg',
	png: 'image/png',
	gif: 'image/gif',
	webp: 'image/webp',
	avif: 'image/avif',
	bmp: 'image/bmp',
	tif: 'image/tiff',
	tiff: 'image/tiff'
};

function mediaTypeOf(name: string): string | null {
	const base = name.split('/').pop() ?? name;
	const index = base.lastIndexOf('.');
	if (index < 0) return null;
	return IMAGE_TYPES[base.slice(index + 1).toLowerCase()] ?? null;
}

/** Résidus macOS et fichiers cachés : jamais des pages, même avec une extension image. */
function isJunk(name: string): boolean {
	if (name.startsWith('__MACOSX/')) return true;
	const base = name.split('/').pop() ?? name;
	return base.startsWith('.');
}

/** Dimensions depuis l'en-tête PNG ou JPEG, sans décoder l'image. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

	// PNG : signature 8 octets, puis IHDR (largeur/hauteur big-endian).
	if (
		bytes.length >= 24 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	) {
		return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
	}

	// JPEG : parcourir les segments jusqu'à un SOF0/1/2.
	if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
		let offset = 2;
		while (offset + 9 < bytes.length) {
			if (bytes[offset] !== 0xff) {
				offset += 1;
				continue;
			}

			const marker = bytes[offset + 1] ?? 0;
			const length = view.getUint16(offset + 2, false);
			if (marker >= 0xc0 && marker <= 0xc2) {
				return {
					height: view.getUint16(offset + 5, false),
					width: view.getUint16(offset + 7, false)
				};
			}
			if (length < 2) break;
			offset += 2 + length;
		}
	}

	return null;
}

export class CbzBook {
	readonly #bytes: Uint8Array;
	readonly #entries: readonly ZipEntry[];
	readonly #blobUrls = new Set<string>();

	private constructor(bytes: Uint8Array, entries: readonly ZipEntry[]) {
		this.#bytes = bytes;
		this.#entries = entries;
	}

	static async open(source: ArrayBuffer | Uint8Array): Promise<CbzBook> {
		const bytes = source instanceof Uint8Array ? source.slice() : new Uint8Array(source);
		const all = readZipEntries(bytes);

		const pages = [...all.values()]
			.filter((entry) => !entry.name.endsWith('/'))
			.filter((entry) => !isJunk(entry.name))
			.filter((entry) => mediaTypeOf(entry.name) !== null)
			.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));

		if (pages.length === 0) {
			throw new ZipError('corrupt', 'CBZ sans page image lisible.');
		}

		return new CbzBook(bytes, pages);
	}

	get pageCount(): number {
		return this.#entries.length;
	}

	get pageNames(): readonly string[] {
		return this.#entries.map((entry) => entry.name);
	}

	/** Décompresse une page et rend une URL `blob:` locale (jamais de réseau). */
	async readPage(index: number): Promise<ComicPage> {
		const entry = this.#entries[index];
		if (!entry) throw new ZipError('corrupt', `Page ${index} absente du CBZ.`);

		const mediaType = mediaTypeOf(entry.name) ?? 'application/octet-stream';
		const data = await readZipEntryData(this.#bytes, entry);
		const url = URL.createObjectURL(new Blob([toArrayBufferCopy(data)], { type: mediaType }));
		this.#blobUrls.add(url);

		const size = imageSize(data);
		return {
			url,
			mediaType,
			bytes: data,
			width: size?.width ?? null,
			height: size?.height ?? null
		};
	}

	revoke(): void {
		for (const url of this.#blobUrls) URL.revokeObjectURL(url);
		this.#blobUrls.clear();
	}
}

function toArrayBufferCopy(data: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(data.byteLength);
	copy.set(data);
	return copy.buffer as ArrayBuffer;
}
