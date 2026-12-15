import { describe, expect, it } from 'bun:test';
import { deflateRawSync } from 'node:zlib';

import {
	MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES,
	ZipError,
	readZipEntries,
	readZipEntryData
} from '../../src/lib/books/zip.js';

interface ZipFixtureEntry {
	name: string;
	data: Uint8Array;
	method?: 0 | 8;
	/** Taille décompressée déclarée dans les en-têtes (pour simuler un mensonge). */
	declaredUncompressedSize?: number;
}

const UTF8 = new TextEncoder();

function buildZip(entries: ZipFixtureEntry[]): Uint8Array {
	const chunks: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const method = entry.method ?? 8;
		const compressed =
			method === 8 ? new Uint8Array(deflateRawSync(entry.data)) : entry.data;
		const name = UTF8.encode(entry.name);
		const declared = entry.declaredUncompressedSize ?? entry.data.byteLength;

		const local = new Uint8Array(30 + name.length);
		const localView = new DataView(local.buffer);
		localView.setUint32(0, 0x04034b50, true);
		localView.setUint16(4, 20, true);
		localView.setUint16(6, 0, true);
		localView.setUint16(8, method, true);
		localView.setUint16(10, 0, true);
		localView.setUint16(12, 0, true);
		localView.setUint32(14, 0, true);
		localView.setUint32(18, compressed.byteLength, true);
		localView.setUint32(22, declared, true);
		localView.setUint16(26, name.length, true);
		localView.setUint16(28, 0, true);
		local.set(name, 30);

		chunks.push(local, compressed);

		const central = new Uint8Array(46 + name.length);
		const centralView = new DataView(central.buffer);
		centralView.setUint32(0, 0x02014b50, true);
		centralView.setUint16(4, 20, true);
		centralView.setUint16(6, 20, true);
		centralView.setUint16(8, 0, true);
		centralView.setUint16(10, method, true);
		centralView.setUint16(12, 0, true);
		centralView.setUint16(14, 0, true);
		centralView.setUint32(16, 0, true);
		centralView.setUint32(20, compressed.byteLength, true);
		centralView.setUint32(24, declared, true);
		centralView.setUint16(28, name.length, true);
		centralView.setUint16(30, 0, true);
		centralView.setUint16(32, 0, true);
		centralView.setUint16(34, 0, true);
		centralView.setUint16(36, 0, true);
		centralView.setUint32(38, 0, true);
		centralView.setUint32(42, offset, true);
		central.set(name, 46);
		centrals.push(central);

		offset += local.byteLength + compressed.byteLength;
	}

	const directoryOffset = offset;
	let directorySize = 0;
	for (const central of centrals) {
		chunks.push(central);
		directorySize += central.byteLength;
	}

	const eocd = new Uint8Array(22);
	const eocdView = new DataView(eocd.buffer);
	eocdView.setUint32(0, 0x06054b50, true);
	eocdView.setUint16(4, 0, true);
	eocdView.setUint16(6, 0, true);
	eocdView.setUint16(8, entries.length, true);
	eocdView.setUint16(10, entries.length, true);
	eocdView.setUint32(12, directorySize, true);
	eocdView.setUint32(16, directoryOffset, true);
	eocdView.setUint16(20, 0, true);
	chunks.push(eocd);

	const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
	const result = new Uint8Array(total);
	let cursor = 0;
	for (const chunk of chunks) {
		result.set(chunk, cursor);
		cursor += chunk.byteLength;
	}
	return result;
}

async function expectZipError(
	promise: Promise<unknown>
): Promise<ZipError> {
	try {
		await promise;
	} catch (error) {
		expect(error).toBeInstanceOf(ZipError);
		return error as ZipError;
	}
	throw new Error('La lecture devait échouer.');
}

describe('lecture ZIP — plafond de décompression', () => {
	it('lit normalement une petite entrée stockée et une petite entrée deflate', async () => {
		const stored = UTF8.encode('bonjour stocké');
		const deflated = UTF8.encode('bonjour compressé '.repeat(20));
		const archive = buildZip([
			{ name: 'stored.txt', data: stored, method: 0 },
			{ name: 'deflated.txt', data: deflated, method: 8 }
		]);
		const entries = readZipEntries(archive);

		const storedData = await readZipEntryData(archive, entries.get('stored.txt')!);
		const deflatedData = await readZipEntryData(archive, entries.get('deflated.txt')!);

		expect(new TextDecoder().decode(storedData)).toBe('bonjour stocké');
		expect(new TextDecoder().decode(deflatedData)).toBe('bonjour compressé '.repeat(20));
	});

	it('rejette tôt une entrée dont la taille déclarée dépasse le plafond', async () => {
		const archive = buildZip([
			{
				name: 'bombe.txt',
				data: UTF8.encode('x'),
				method: 8,
				declaredUncompressedSize: MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES + 1
			}
		]);
		const entry = readZipEntries(archive).get('bombe.txt')!;

		const error = await expectZipError(readZipEntryData(archive, entry));

		expect(error.kind).toBe('corrupt');
		expect(error.message).toContain('bombe.txt');
	});

	it('applique le plafond au flux décompressé même si l’en-tête ment', async () => {
		const payload = new Uint8Array(256 * 1024).fill(0x61);
		const archive = buildZip([
			{
				name: 'menteur.txt',
				data: payload,
				method: 8,
				// Déclare 16 octets alors que le flux en produit 256 Kio.
				declaredUncompressedSize: 16
			}
		]);
		const entry = readZipEntries(archive).get('menteur.txt')!;
		expect(entry.uncompressedSize).toBe(16);

		const error = await expectZipError(readZipEntryData(archive, entry, 1024));

		expect(error.kind).toBe('corrupt');
		expect(error.message).toContain('menteur.txt');
	});

	it('accepte une entrée sous un plafond personnalisé et rejette juste au-dessus', async () => {
		const data = new Uint8Array(2048).fill(0x62);
		const archive = buildZip([{ name: 'page.bin', data, method: 8 }]);
		const entry = readZipEntries(archive).get('page.bin')!;

		const decoded = await readZipEntryData(archive, entry, 2048);
		expect(decoded.byteLength).toBe(2048);

		const error = await expectZipError(readZipEntryData(archive, entry, 2047));
		expect(error.kind).toBe('corrupt');
	});
});
