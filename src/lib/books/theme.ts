/**
 * Thème du lecteur (partagé EPUB / PDF / CBZ).
 *
 * Le lecteur suit le thème de l'application et propose un basculement
 * clair/sombre local : la palette vient des variables CSS du shell, pas d'une
 * couleur codée en dur.
 */
export type ReaderTheme = 'dark' | 'light';

export interface ReaderPalette {
	readonly background: string;
	readonly color: string;
	readonly colorScheme: ReaderTheme;
}

export function initialReaderTheme(): ReaderTheme {
	if (typeof document === 'undefined') return 'dark';
	const id = document.documentElement.dataset.theme ?? '';
	return id === 'light' || id.includes('latte') ? 'light' : 'dark';
}

export function readerPalette(mode: ReaderTheme): ReaderPalette {
	if (typeof window === 'undefined') {
		return { background: '', color: '', colorScheme: mode };
	}

	const styles = getComputedStyle(document.documentElement);
	if (mode === 'light') {
		return {
			background: styles.getPropertyValue('--reader-light-bg').trim(),
			color: styles.getPropertyValue('--reader-light-text').trim(),
			colorScheme: 'light'
		};
	}

	return {
		background: styles.getPropertyValue('--color-bg').trim(),
		color: styles.getPropertyValue('--color-text').trim(),
		colorScheme: 'dark'
	};
}
