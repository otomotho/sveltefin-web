export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'sveltefin.theme';
export const THEME_ATTRIBUTE = 'data-theme';

export function isTheme(value: string | null | undefined): value is Theme {
	return value === 'dark' || value === 'light';
}

export function resolveInitialTheme(stored: string | null, prefersLight: boolean): Theme {
	if (isTheme(stored)) return stored;
	return prefersLight ? 'light' : 'dark';
}

export function prefersLightTheme(win: Window = window): boolean {
	return (
		typeof win.matchMedia === 'function' && win.matchMedia('(prefers-color-scheme: light)').matches
	);
}

export function readTheme(doc: Document = document): Theme {
	const attribute = doc.documentElement.getAttribute(THEME_ATTRIBUTE);
	if (isTheme(attribute)) return attribute;

	const win = doc.defaultView ?? window;
	return resolveInitialTheme(null, prefersLightTheme(win));
}

export function applyTheme(theme: Theme, doc: Document = document): void {
	doc.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
}

export function toggleTheme(theme: Theme): Theme {
	return theme === 'dark' ? 'light' : 'dark';
}

export function persistTheme(theme: Theme, storage: Pick<Storage, 'setItem'> = localStorage): void {
	storage.setItem(THEME_STORAGE_KEY, theme);
}
