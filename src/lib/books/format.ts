/**
 * Format d'un livre et dispatch vers le bon lecteur (issue 118).
 *
 * Jellyfin renseigne `Container` avec l'extension du fichier pour les livres
 * (`epub`, `pdf`, `cbz`), parfois avec un type MIME selon le scanner. Le nom et
 * le chemin servent de repli quand le serveur ne donne pas de `Container`.
 * Un format inconnu n'est jamais ouvert « quand même » : l'appelant affiche
 * une erreur propre.
 */
export type BookFormat = 'epub' | 'pdf' | 'cbz';

export const BOOK_FORMATS: readonly BookFormat[] = ['epub', 'pdf', 'cbz'];

export class UnsupportedBookFormatError extends Error {
	readonly kind = 'unsupported' as const;

	constructor(readonly format: string | null) {
		super(
			format
				? `Format de livre non pris en charge : ${format}.`
				: 'Format de livre non pris en charge.'
		);
		this.name = 'UnsupportedBookFormatError';
	}
}

const CONTAINER_ALIASES: Record<string, BookFormat> = {
	epub: 'epub',
	'application/epub+zip': 'epub',
	pdf: 'pdf',
	'application/pdf': 'pdf',
	'application/x-pdf': 'pdf',
	cbz: 'cbz',
	'application/vnd.comicbook+zip': 'cbz',
	'application/x-cbz': 'cbz'
};

function normalizeContainer(value: string): string {
	return value.trim().toLowerCase().replace(/^\./, '');
}

/** Extrait le format d'une extension de fichier (`livre.PDF` → `pdf`). */
export function formatFromFileName(name: string | null | undefined): BookFormat | null {
	if (!name) return null;

	const base = name.split(/[\\/]/).pop() ?? name;
	const index = base.lastIndexOf('.');
	if (index < 0) return null;

	const extension = base.slice(index + 1).toLowerCase();
	return BOOK_FORMATS.includes(extension as BookFormat) ? (extension as BookFormat) : null;
}

export interface BookFormatSource {
	readonly Container?: string | null;
	readonly Name?: string | null;
	readonly Path?: string | null;
}

export function detectBookFormat(
	item: BookFormatSource | null | undefined
): BookFormat | null {
	if (!item) return null;

	const container = item.Container ? normalizeContainer(item.Container) : '';
	if (container) {
		const mapped = CONTAINER_ALIASES[container];
		if (mapped) return mapped;
	}

	return formatFromFileName(item.Name) ?? formatFromFileName(item.Path);
}
