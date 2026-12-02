/**
 * Catalogue des thèmes de la référence `jellyfin-web` (`src/config.json`, commit
 * 6d967b1). L'ordre, les noms et les couleurs sont ceux du serveur : ils alimentent
 * `static/config.json` et `meta[name=theme-color]`.
 */
export const THEME_IDS = [
	'appletv',
	'blueradiance',
	'catppuccin-latte',
	'catppuccin-frappe',
	'catppuccin-macchiato',
	'catppuccin-mocha',
	'dark',
	'light',
	'purplehaze',
	'wmc'
] as const;

export type ThemeId = (typeof THEME_IDS)[number];
export type ThemeScheme = 'dark' | 'light';

export interface ThemeDefinition {
	readonly id: ThemeId;
	readonly name: string;
	readonly color: string;
	readonly scheme: ThemeScheme;
	readonly isDefault?: boolean;
}

export const DEFAULT_THEME_ID: ThemeId = 'dark';

export const THEMES: readonly ThemeDefinition[] = [
	{ id: 'appletv', name: 'Apple TV', color: '#bcbcbc', scheme: 'light' },
	{ id: 'blueradiance', name: 'Blue Radiance', color: '#011432', scheme: 'dark' },
	{ id: 'catppuccin-latte', name: 'Catppuccin - Latte', color: '#eff1f5', scheme: 'light' },
	{ id: 'catppuccin-frappe', name: 'Catppuccin - Frappe', color: '#303446', scheme: 'dark' },
	{ id: 'catppuccin-macchiato', name: 'Catppuccin - Macchiato', color: '#24273a', scheme: 'dark' },
	{ id: 'catppuccin-mocha', name: 'Catppuccin - Mocha', color: '#1e1e2e', scheme: 'dark' },
	{ id: 'dark', name: 'Dark', color: '#202020', scheme: 'dark', isDefault: true },
	{ id: 'light', name: 'Light', color: '#303030', scheme: 'light' },
	{ id: 'purplehaze', name: 'Purple Haze', color: '#000420', scheme: 'dark' },
	{ id: 'wmc', name: 'WMC', color: '#0c2450', scheme: 'dark' }
];

const THEMES_BY_ID = new Map<string, ThemeDefinition>(
	THEMES.map((theme) => [theme.id, theme] as const)
);

export function isThemeId(value: unknown): value is ThemeId {
	return typeof value === 'string' && THEMES_BY_ID.has(value);
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
	return THEMES_BY_ID.get(id) ?? (THEMES_BY_ID.get(DEFAULT_THEME_ID) as ThemeDefinition);
}
