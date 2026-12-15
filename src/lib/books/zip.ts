/**
 * Lecture d'une archive ZIP en mémoire, partagée par l'EPUB (#24) et les
 * comics CBZ (issue 118).
 *
 * Aucune dépendance : le répertoire central est lu à la main et la
 * décompression utilise `DecompressionStream('deflate-raw')`, natif dans les
 * navigateurs ciblés. Les entrées sont retournées telles quelles ; c'est
 * l'appelant qui décide ce qu'il expose (HTML expurgé, image, etc.).
 */
export type ZipErrorKind = 'corrupt' | 'unsupported';

export class ZipError extends Error {
	readonly kind: ZipErrorKind;

	constructor(kind: ZipErrorKind, message: string) {
		super(message);
		this.name = 'ZipError';
		this.kind = kind;
	}
}

export interface ZipEntry {
	readonly name: string;
	readonly method: number;
	readonly compressedSize: number;
	readonly uncompressedSize: number;
	readonly dataOffset: number;
}

/**
 * Plafond par défaut de la taille décompressée d'une entrée ZIP (128 Mio).
 * Une entrée plus grosse est rejetée avec un `ZipError` de kind `corrupt` :
 * cela protège la mémoire de l'onglet contre les archives hostiles (zip bombs).
 */
export const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const UTF8 = new TextDecoder('utf-8');

/** Copie dans un `ArrayBuffer` simple : `BlobPart` refuse `ArrayBufferLike`. */
export function toArrayBuffer(data: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(data.byteLength);
	copy.set(data);
	return copy.buffer as ArrayBuffer;
}

function findEndOfCentralDirectory(bytes: Uint8Array): number {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const minimum = Math.max(0, bytes.length - 65_557);

	for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
		if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
	}

	return -1;
}

export function readZipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
	const eocd = findEndOfCentralDirectory(bytes);
	if (eocd < 0) throw new ZipError('corrupt', 'Archive invalide : fin de ZIP introuvable.');

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const entryCount = view.getUint16(eocd + 10, true);
	const directoryOffset = view.getUint32(eocd + 16, true);

	if (entryCount === 0) throw new ZipError('corrupt', 'Archive vide.');

	const entries = new Map<string, ZipEntry>();
	let cursor = directoryOffset;

	for (let index = 0; index < entryCount; index += 1) {
		if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
			throw new ZipError('corrupt', 'Répertoire central ZIP illisible.');
		}

		const method = view.getUint16(cursor + 10, true);
		const compressedSize = view.getUint32(cursor + 20, true);
		const uncompressedSize = view.getUint32(cursor + 24, true);
		const nameLength = view.getUint16(cursor + 28, true);
		const extraLength = view.getUint16(cursor + 30, true);
		const commentLength = view.getUint16(cursor + 32, true);
		const localOffset = view.getUint32(cursor + 42, true);
		const name = UTF8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));

		if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
			throw new ZipError('corrupt', `En-tête local ZIP illisible pour ${name}.`);
		}

		const localNameLength = view.getUint16(localOffset + 26, true);
		const localExtraLength = view.getUint16(localOffset + 28, true);
		const dataOffset = localOffset + 30 + localNameLength + localExtraLength;

		entries.set(name, {
			name,
			method,
			compressedSize,
			uncompressedSize,
			dataOffset
		});

		cursor += 46 + nameLength + extraLength + commentLength;
	}

	return entries;
}

function tooLargeError(entry: ZipEntry, maxUncompressedBytes: number): ZipError {
	return new ZipError(
		'corrupt',
		`Entrée ZIP trop volumineuse : ${entry.name} (plafond ${maxUncompressedBytes} octets).`
	);
}

/**
 * Octets décompressés d'une entrée (méthode `store` ou `deflate`).
 *
 * `maxUncompressedBytes` plafonne la taille décompressée : une entrée dont la
 * taille déclarée dépasse le plafond est rejetée avant toute allocation, et le
 * flux deflate est compté bloc par bloc pour qu'un en-tête menteur ne puisse
 * pas dépasser le plafond.
 */
export async function readZipEntryData(
	bytes: Uint8Array,
	entry: ZipEntry,
	maxUncompressedBytes = MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES
): Promise<Uint8Array> {
	if (entry.uncompressedSize > maxUncompressedBytes) {
		throw tooLargeError(entry, maxUncompressedBytes);
	}

	if (entry.dataOffset + entry.compressedSize > bytes.length) {
		throw new ZipError('corrupt', `Entrée ZIP tronquée : ${entry.name}.`);
	}

	if (entry.method === 0) {
		if (entry.compressedSize > maxUncompressedBytes) {
			throw tooLargeError(entry, maxUncompressedBytes);
		}
		return bytes.slice(entry.dataOffset, entry.dataOffset + entry.compressedSize);
	}

	if (entry.method !== 8) {
		throw new ZipError('unsupported', `Compression ZIP non gérée (${entry.method}).`);
	}

	const Stream = globalThis.DecompressionStream;
	if (typeof Stream !== 'function') {
		throw new ZipError('unsupported', 'Décompression deflate indisponible dans ce navigateur.');
	}

	const compressed = bytes.slice(entry.dataOffset, entry.dataOffset + entry.compressedSize);
	try {
		const stream = new Blob([toArrayBuffer(compressed)])
			.stream()
			.pipeThrough(new Stream('deflate-raw'));
		const reader = stream.getReader();
		const chunks: Uint8Array[] = [];
		let total = 0;

		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			total += value.byteLength;
			if (total > maxUncompressedBytes) {
				await reader.cancel().catch(() => {});
				throw tooLargeError(entry, maxUncompressedBytes);
			}
			chunks.push(value);
		}

		const result = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			result.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return result;
	} catch (error) {
		if (error instanceof ZipError) throw error;
		throw new ZipError('corrupt', `Entrée ZIP illisible : ${entry.name}.`);
	}
}
