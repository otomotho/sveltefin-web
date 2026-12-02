/**
 * Lecture d'un EPUB sans dépendance externe (voir ADR-0006).
 *
 * Le contenu d'un livre est **non fiable** : ce module ne rend rien lui-même.
 * Il décompresse le ZIP, lit l'OPF, la table des matières et les chapitres, puis
 * renvoie un HTML expurgé (scripts, gestionnaires inline, liens `javascript:`,
 * ressources distantes) que le lecteur place dans une iframe `sandbox` sans
 * `allow-scripts`. Les images locales sont converties en `blob:` pour ne jamais
 * laisser le livre appeler le réseau.
 */
export type EpubErrorKind = 'corrupt' | 'protected' | 'unsupported';

export class EpubError extends Error {
	readonly kind: EpubErrorKind;

	constructor(kind: EpubErrorKind, message: string) {
		super(message);
		this.name = 'EpubError';
		this.kind = kind;
	}
}

export interface EpubMetadata {
	readonly title: string | null;
	readonly author: string | null;
	readonly language: string | null;
	readonly direction: 'ltr' | 'rtl';
}

export interface EpubChapter {
	readonly href: string;
	readonly label: string;
}

export interface EpubTocItem {
	readonly label: string;
	readonly href: string;
	/** Index dans le spine ; `-1` quand la cible n'est pas un chapitre lisible. */
	readonly chapterIndex: number;
	readonly children: readonly EpubTocItem[];
}

export interface EpubChapterContent {
	readonly html: string;
	readonly css: string;
}

interface ZipEntry {
	readonly name: string;
	readonly method: number;
	readonly compressedSize: number;
	readonly uncompressedSize: number;
	readonly dataOffset: number;
}

interface ManifestItem {
	readonly id: string;
	readonly href: string;
	readonly mediaType: string;
	readonly properties: readonly string[];
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const UTF8 = new TextDecoder('utf-8');

/** Copie dans un `ArrayBuffer` simple : `BlobPart` refuse `ArrayBufferLike`. */
function toArrayBuffer(data: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(data.byteLength);
	copy.set(data);
	return copy.buffer as ArrayBuffer;
}

// ---------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------

function findEndOfCentralDirectory(bytes: Uint8Array): number {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const minimum = Math.max(0, bytes.length - 65_557);

	for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
		if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
	}

	return -1;
}

function readZipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
	const eocd = findEndOfCentralDirectory(bytes);
	if (eocd < 0) throw new EpubError('corrupt', 'Archive EPUB invalide : fin de ZIP introuvable.');

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const entryCount = view.getUint16(eocd + 10, true);
	const directoryOffset = view.getUint32(eocd + 16, true);

	if (entryCount === 0) throw new EpubError('corrupt', 'Archive EPUB vide.');

	const entries = new Map<string, ZipEntry>();
	let cursor = directoryOffset;

	for (let index = 0; index < entryCount; index += 1) {
		if (view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
			throw new EpubError('corrupt', 'Répertoire central ZIP illisible.');
		}

		const method = view.getUint16(cursor + 10, true);
		const compressedSize = view.getUint32(cursor + 20, true);
		const uncompressedSize = view.getUint32(cursor + 24, true);
		const nameLength = view.getUint16(cursor + 28, true);
		const extraLength = view.getUint16(cursor + 30, true);
		const commentLength = view.getUint16(cursor + 32, true);
		const localOffset = view.getUint32(cursor + 42, true);
		const name = UTF8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));

		if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
			throw new EpubError('corrupt', `En-tête local ZIP illisible pour ${name}.`);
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

async function inflate(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
	if (entry.method === 0) return bytes.slice(entry.dataOffset, entry.dataOffset + entry.compressedSize);
	if (entry.method !== 8) {
		throw new EpubError('unsupported', `Compression ZIP non gérée (${entry.method}).`);
	}

	const Stream = globalThis.DecompressionStream;
	if (typeof Stream !== 'function') {
		throw new EpubError('unsupported', 'Décompression deflate indisponible dans ce navigateur.');
	}

	const compressed = bytes.slice(entry.dataOffset, entry.dataOffset + entry.compressedSize);
	try {
		const stream = new Blob([toArrayBuffer(compressed)]).stream().pipeThrough(new Stream('deflate-raw'));
		return new Uint8Array(await new Response(stream).arrayBuffer());
	} catch {
		throw new EpubError('corrupt', `Entrée ZIP illisible : ${entry.name}.`);
	}
}

// ---------------------------------------------------------------------------
// XML/HTML et chemins
// ---------------------------------------------------------------------------

function parseMarkup(text: string): Document {
	return new DOMParser().parseFromString(text, 'text/html');
}

function elements(doc: Document | Element): Element[] {
	return Array.from(doc.querySelectorAll('*'));
}

function localName(element: Element): string {
	const name = element.localName ?? element.tagName;
	return name.toLowerCase().split(':').pop() ?? '';
}

function elementsNamed(root: Document | Element, name: string): Element[] {
	const wanted = name.toLowerCase();
	return elements(root).filter((element) => localName(element) === wanted);
}

function firstNamed(root: Document | Element, name: string): Element | null {
	return elementsNamed(root, name)[0] ?? null;
}

function textOf(element: Element | null): string {
	return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function normalizePath(path: string): string {
	const parts: string[] = [];
	for (const part of path.split('/')) {
		if (!part || part === '.') continue;
		if (part === '..') {
			parts.pop();
			continue;
		}
		parts.push(part);
	}
	return parts.join('/');
}

function directoryOf(path: string): string {
	const index = path.lastIndexOf('/');
	return index < 0 ? '' : path.slice(0, index);
}

interface ResolvedHref {
	readonly path: string;
	readonly fragment: string;
	readonly external: boolean;
}

function resolveHref(basePath: string, href: string): ResolvedHref {
	const hashIndex = href.indexOf('#');
	const fragment = hashIndex >= 0 ? href.slice(hashIndex + 1) : '';
	const withoutFragment = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
	const withoutQuery = withoutFragment.split('?')[0] ?? '';
	let decoded = withoutQuery;
	try {
		decoded = decodeURIComponent(withoutQuery);
	} catch {
		// Un pourcentage invalide reste tel quel : le chemin sera introuvable,
		// ce qui produit un chapitre vide plutôt qu'une exception.
	}

	if (/^[a-z][a-z0-9+.-]*:/i.test(decoded)) {
		return { path: decoded, fragment, external: true };
	}

	return {
		path: normalizePath(`${directoryOf(basePath)}/${decoded}`),
		fragment,
		external: false
	};
}

// ---------------------------------------------------------------------------
// HTML du chapitre
// ---------------------------------------------------------------------------

const BLOCKED_ELEMENTS = [
	'script',
	'iframe',
	'frame',
	'frameset',
	'object',
	'embed',
	'applet',
	'form',
	'input',
	'button',
	'select',
	'textarea',
	'link',
	'meta',
	'base',
	'noscript',
	'audio',
	'video',
	'source',
	'track',
	'canvas'
] as const;

const URL_ATTRIBUTES = new Set(['src', 'href', 'xlink:href', 'poster', 'background', 'action', 'formaction', 'srcset', 'data']);

function removeComments(root: Element): void {
	const walker = root.ownerDocument.createTreeWalker(root, 128);
	const comments: Comment[] = [];

	while (walker.nextNode()) {
		if (walker.currentNode.nodeType === 8) comments.push(walker.currentNode as Comment);
	}

	for (const comment of comments) comment.remove();
}

function isUnsafeStyle(value: string): boolean {
	return /url\s*\(|expression\s*\(|javascript:/i.test(value);
}

function isImagePath(path: string, items: Map<string, ManifestItem>): boolean {
	const type = items.get(path)?.mediaType ?? '';
	if (type.startsWith('image/')) return true;
	return /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(path);
}

// ---------------------------------------------------------------------------
// Livre
// ---------------------------------------------------------------------------

interface BookInternals {
	readonly bytes: Uint8Array;
	readonly entries: Map<string, ZipEntry>;
	readonly items: Map<string, ManifestItem>;
}

export class EpubBook {
	readonly #internals: BookInternals;
	readonly #spine: readonly string[];
	readonly #metadata: EpubMetadata;
	readonly #toc: readonly EpubTocItem[];
	readonly #chapters: readonly EpubChapter[];
	readonly #chapterWeights: readonly number[];
	readonly #blobUrls = new Set<string>();

	private constructor(
		internals: BookInternals,
		spine: readonly string[],
		metadata: EpubMetadata,
		toc: readonly EpubTocItem[],
		chapters: readonly EpubChapter[],
		weights: readonly number[]
	) {
		this.#internals = internals;
		this.#spine = spine;
		this.#metadata = metadata;
		this.#toc = toc;
		this.#chapters = chapters;
		this.#chapterWeights = weights;
	}

	static async open(source: ArrayBuffer | Uint8Array): Promise<EpubBook> {
		const bytes = source instanceof Uint8Array ? source.slice() : new Uint8Array(source);

		try {
			const entries = readZipEntries(bytes);
			if (!entries.has('META-INF/container.xml')) {
				throw new EpubError('corrupt', 'EPUB sans META-INF/container.xml.');
			}

			const container = parseMarkup(await readEntryText(bytes, entries, 'META-INF/container.xml'));
			const rootfile = elementsNamed(container, 'rootfile').find(
				(element) => element.getAttribute('media-type') === 'application/oebps-package+xml'
			);
			const opfPath = rootfile?.getAttribute('full-path');
			if (!opfPath) throw new EpubError('corrupt', 'EPUB sans fichier OPF.');

			if (entries.has('META-INF/encryption.xml')) {
				const encryption = await readEntryText(bytes, entries, 'META-INF/encryption.xml');
				if (/EncryptedData/i.test(encryption)) {
					throw new EpubError('protected', 'Cet EPUB est protégé par un DRM.');
				}
			}

			const opf = parseMarkup(await readEntryText(bytes, entries, opfPath));
			const packageElement = firstNamed(opf, 'package');
			if (!packageElement) throw new EpubError('corrupt', 'OPF sans élément package.');

			const items = readManifest(opf, opfPath);
			const itemsById = new Map([...items.values()].map((item) => [item.id, item]));
			const spineElement = firstNamed(opf, 'spine');
			const spine = readSpine(opf, itemsById).filter((href) => entries.has(href));
			if (spine.length === 0) throw new EpubError('corrupt', 'EPUB sans chapitre lisible.');

			const metadata = readMetadata(opf, spineElement, packageElement);
			const toc = await readTableOfContents(opf, opfPath, items, itemsById, spine, bytes, entries);
			const chapters = buildChapters(spine, toc);
			const weights = spine.map((path) => Math.max(1, entries.get(path)?.uncompressedSize ?? 1));

			const internals: BookInternals = { bytes, entries, items };
			return new EpubBook(internals, spine, metadata, toc, chapters, weights);
		} catch (error) {
			if (error instanceof EpubError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new EpubError('corrupt', `EPUB illisible : ${message}`);
		}
	}

	get metadata(): EpubMetadata {
		return this.#metadata;
	}

	get chapters(): readonly EpubChapter[] {
		return this.#chapters;
	}

	get toc(): readonly EpubTocItem[] {
		return this.#toc;
	}

	get chapterWeights(): readonly number[] {
		return this.#chapterWeights;
	}

	/** Index du spine pour un href (fragment et chemin relatif tolérés). */
	chapterIndexForHref(href: string): number {
		const base = this.#spine[0] ?? '';
		const resolved = resolveHref(base, href);
		return this.#spine.indexOf(resolved.path);
	}

	async readChapter(index: number): Promise<EpubChapterContent> {
		const path = this.#spine[index];
		if (!path) throw new EpubError('corrupt', `Chapitre ${index} absent du spine.`);

		const raw = await readEntryText(this.#internals.bytes, this.#internals.entries, path);
		const document = parseMarkup(raw);
		const body = document.body ?? document.documentElement;
		if (!body) throw new EpubError('corrupt', 'Chapitre vide.');

		removeComments(body);

		for (const selector of BLOCKED_ELEMENTS) {
			for (const element of Array.from(body.querySelectorAll(selector))) element.remove();
		}

		const inlineStyles: string[] = [];
		for (const style of Array.from(body.querySelectorAll('style'))) {
			inlineStyles.push(await this.#sanitizeCss(style.textContent ?? '', path));
			style.remove();
		}

		await this.#sanitizeBody(body, path);

		const linkedStyles: string[] = [];
		for (const item of this.#internals.items.values()) {
			if (item.mediaType === 'text/css' && this.#internals.entries.has(item.href)) {
				const css = await readEntryText(this.#internals.bytes, this.#internals.entries, item.href);
				linkedStyles.push(await this.#sanitizeCss(css, item.href));
			}
		}

		return {
			html: body.innerHTML,
			css: [...linkedStyles, ...inlineStyles].join('\n')
		};
	}

	/** Libère les URL `blob:` créées pour les images. */
	revoke(): void {
		for (const url of this.#blobUrls) URL.revokeObjectURL(url);
		this.#blobUrls.clear();
	}

	async #sanitizeBody(body: Element, chapterPath: string): Promise<void> {
		for (const element of elements(body)) {
			for (const attribute of Array.from(element.attributes)) {
				const name = attribute.name.toLowerCase();

				if (name.startsWith('on')) {
					element.removeAttribute(attribute.name);
					continue;
				}

				if (URL_ATTRIBUTES.has(name)) {
					if (name === 'href' || name === 'xlink:href' || name === 'data') {
						const local = element.localName?.toLowerCase() === 'image' || element.localName?.toLowerCase() === 'img';
						if (local && name !== 'href') {
							await this.#rewriteResource(element, attribute.name, attribute.value, chapterPath);
						} else {
							element.removeAttribute(attribute.name);
						}
						continue;
					}

					if (name === 'src' || name === 'poster' || name === 'background') {
						await this.#rewriteResource(element, attribute.name, attribute.value, chapterPath);
						continue;
					}

					element.removeAttribute(attribute.name);
					continue;
				}

				if (name === 'style' && isUnsafeStyle(attribute.value)) {
					element.removeAttribute(attribute.name);
				}

				if (name === 'srcdoc') element.removeAttribute(attribute.name);
			}
		}
	}

	async #rewriteResource(
		element: Element,
		attributeName: string,
		value: string,
		chapterPath: string
	): Promise<void> {
		const tag = element.localName?.toLowerCase() ?? '';
		const resolved = resolveHref(chapterPath, value);

		if (resolved.external || (!isImagePath(resolved.path, this.#internals.items) && tag !== 'image')) {
			element.removeAttribute(attributeName);
			return;
		}

		const entry = this.#internals.entries.get(resolved.path);
		if (!entry) {
			element.removeAttribute(attributeName);
			return;
		}

		try {
			const data = await inflate(this.#internals.bytes, entry);
			const mediaType =
				this.#internals.items.get(resolved.path)?.mediaType ??
				guessMediaType(resolved.path);
			const url = URL.createObjectURL(new Blob([toArrayBuffer(data)], { type: mediaType }));
			this.#blobUrls.add(url);
			element.setAttribute(attributeName, url);
		} catch {
			element.removeAttribute(attributeName);
		}
	}

	async #sanitizeCss(css: string, basePath: string): Promise<string> {
		let output = css.replace(/@import[^;]*;?/gi, '').replace(/expression\s*\(/gi, 'none(');
		const pattern = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
		let result = '';
		let cursor = 0;

		for (const match of output.matchAll(pattern)) {
			const index = match.index ?? 0;
			result += output.slice(cursor, index);
			cursor = index + match[0].length;

			const target = (match[2] ?? '').trim();
			const resolved = resolveHref(basePath, target);

			if (/^data:/i.test(target)) {
				result += match[0];
				continue;
			}

			if (resolved.external) {
				result += 'none';
				continue;
			}

			const entry = this.#internals.entries.get(resolved.path);
			if (!entry || !isImagePath(resolved.path, this.#internals.items)) {
				result += 'none';
				continue;
			}

			const data = await inflate(this.#internals.bytes, entry);
			const mediaType =
				this.#internals.items.get(resolved.path)?.mediaType ?? guessMediaType(resolved.path);
			const url = URL.createObjectURL(new Blob([toArrayBuffer(data)], { type: mediaType }));
			this.#blobUrls.add(url);
			result += `url("${url}")`;
		}

		result += output.slice(cursor);
		output = result.replace(/javascript:/gi, '').replace(/<\/style/gi, '');
		return output;
	}
}

function guessMediaType(path: string): string {
	if (/\.png$/i.test(path)) return 'image/png';
	if (/\.jpe?g$/i.test(path)) return 'image/jpeg';
	if (/\.gif$/i.test(path)) return 'image/gif';
	if (/\.webp$/i.test(path)) return 'image/webp';
	if (/\.svg$/i.test(path)) return 'image/svg+xml';
	if (/\.avif$/i.test(path)) return 'image/avif';
	return 'application/octet-stream';
}

async function readEntryText(
	bytes: Uint8Array,
	entries: Map<string, ZipEntry>,
	path: string
): Promise<string> {
	const entry = entries.get(path);
	if (!entry) throw new EpubError('corrupt', `Fichier EPUB manquant : ${path}.`);
	return UTF8.decode(await inflate(bytes, entry));
}

function readManifest(opf: Document, opfPath: string): Map<string, ManifestItem> {
	const manifest = firstNamed(opf, 'manifest');
	const items = new Map<string, ManifestItem>();

	for (const element of elementsNamed(manifest ?? opf, 'item')) {
		const id = element.getAttribute('id');
		const href = element.getAttribute('href');
		const mediaType = element.getAttribute('media-type') ?? '';

		if (!id || !href) continue;

		const resolved = resolveHref(opfPath, href);
		items.set(resolved.path, {
			id,
			href: resolved.path,
			mediaType,
			properties: (element.getAttribute('properties') ?? '').split(/\s+/).filter(Boolean)
		});
	}

	return items;
}

function readSpine(opf: Document, itemsById: Map<string, ManifestItem>): string[] {
	const spine = firstNamed(opf, 'spine');
	if (!spine) return [];

	return elementsNamed(spine, 'itemref')
		.filter((element) => element.getAttribute('linear') !== 'no')
		.map((element) => element.getAttribute('idref') ?? '')
		.map((idref) => itemsById.get(idref)?.href)
		.filter((href): href is string => Boolean(href));
}

function readMetadata(
	opf: Document,
	spine: Element | null,
	pkg: Element
): EpubMetadata {
	const metadata = firstNamed(opf, 'metadata') ?? opf.documentElement;

	const findText = (name: string): string | null => {
		for (const element of elementsNamed(metadata, name)) {
			const value = textOf(element);
			if (value) return value;
		}
		return null;
	};

	const direction =
		spine?.getAttribute('page-progression-direction')?.toLowerCase() === 'rtl' ||
		pkg.getAttribute('dir')?.toLowerCase() === 'rtl'
			? 'rtl'
			: 'ltr';

	return {
		title: findText('title'),
		author: findText('creator'),
		language: findText('language'),
		direction
	};
}

async function readTableOfContents(
	opf: Document,
	opfPath: string,
	items: Map<string, ManifestItem>,
	itemsById: Map<string, ManifestItem>,
	spine: readonly string[],
	bytes: Uint8Array,
	entries: Map<string, ZipEntry>
): Promise<EpubTocItem[]> {
	const navItem = [...items.values()].find((item) => item.properties.includes('nav'));
	if (navItem) {
		const nav = parseMarkup(await readEntryText(bytes, entries, navItem.href));
		const parsed = parseNavDocument(nav, navItem.href, spine);
		if (parsed.length > 0) return parsed;
	}

	const spineElement = firstNamed(opf, 'spine');
	const tocId = spineElement?.getAttribute('toc');
	const ncxItem = tocId ? itemsById.get(tocId) : undefined;
	if (ncxItem && entries.has(ncxItem.href)) {
		const ncx = parseMarkup(await readEntryText(bytes, entries, ncxItem.href));
		const parsed = parseNcx(ncx, ncxItem.href, spine);
		if (parsed.length > 0) return parsed;
	}

	return spine.map((href, index) => ({
		label: chapterLabelFromPath(href),
		href,
		chapterIndex: index,
		children: []
	}));
}

function parseNavDocument(
	document: Document,
	navPath: string,
	spine: readonly string[]
): EpubTocItem[] {
	const nav = elementsNamed(document, 'nav').find((element) => {
		const type = (element.getAttribute('epub:type') ?? element.getAttribute('type') ?? '').toLowerCase();
		return type.split(/\s+/).includes('toc');
	});
	if (!nav) return [];

	const list = directChild(nav, 'ol');
	return list ? parseNavList(list, navPath, spine) : [];
}

function parseNavList(list: Element, navPath: string, spine: readonly string[]): EpubTocItem[] {
	const result: EpubTocItem[] = [];

	for (const item of directChildren(list, 'li')) {
		const anchor = directChild(item, 'a') ?? directChild(item, 'span');
		const label = textOf(anchor);
		const href = anchor?.getAttribute('href') ?? '';
		const resolved = resolveHref(navPath, href);
		const chapterIndex = spine.indexOf(resolved.path);
		const sublist = directChild(item, 'ol');

		if (!label) continue;

		result.push({
			label,
			href,
			chapterIndex,
			children: sublist ? parseNavList(sublist, navPath, spine) : []
		});
	}

	return result;
}

function parseNcx(document: Document, ncxPath: string, spine: readonly string[]): EpubTocItem[] {
	const navMap = firstNamed(document, 'navmap');
	if (!navMap) return [];

	const parsePoints = (parent: Element): EpubTocItem[] => {
		const result: EpubTocItem[] = [];

		for (const point of directChildren(parent, 'navpoint')) {
			const label = textOf(firstNamed(point, 'text'));
			const content = firstNamed(point, 'content');
			const src = content?.getAttribute('src') ?? '';
			const resolved = resolveHref(ncxPath, src);

			result.push({
				label: label || chapterLabelFromPath(resolved.path),
				href: src,
				chapterIndex: spine.indexOf(resolved.path),
				children: parsePoints(point)
			});
		}

		return result;
	};

	return parsePoints(navMap);
}

function directChildren(parent: Element, name: string): Element[] {
	return Array.from(parent.children).filter((child) => localName(child) === name.toLowerCase());
}

function directChild(parent: Element, name: string): Element | null {
	return directChildren(parent, name)[0] ?? null;
}

function chapterLabelFromPath(path: string): string {
	const name = path.split('/').pop() ?? path;
	return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
}

function buildChapters(spine: readonly string[], toc: readonly EpubTocItem[]): EpubChapter[] {
	const labels = new Map<string, string>();

	const visit = (items: readonly EpubTocItem[]): void => {
		for (const item of items) {
			if (item.chapterIndex >= 0) {
				const path = spine[item.chapterIndex];
				if (path && !labels.has(path)) labels.set(path, item.label);
			}
			visit(item.children);
		}
	};
	visit(toc);

	return spine.map((href) => ({
		href,
		label: labels.get(href) ?? chapterLabelFromPath(href)
	}));
}
