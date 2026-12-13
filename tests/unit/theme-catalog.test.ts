import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { THEME_IDS, THEMES } from '#lib/theme.js';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

interface ConfiguredTheme {
	id: string;
	name: string;
	color: string;
	default?: boolean;
}

const config = JSON.parse(read('../../static/config.json')) as { themes: ConfiguredTheme[] };

const REQUIRED_TOKENS = [
	'--color-bg',
	'--color-surface',
	'--color-surface-raised',
	'--color-border',
	'--color-text',
	'--color-text-muted',
	'--color-accent',
	'--color-accent-text',
	'--color-accent-soft',
	'--color-on-accent',
	'--color-focus',
	'--shadow-card'
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function themeBlock(id: string): string | null {
	const css = read(`../../static/themes/${id}.css`);
	const match = css.match(
		new RegExp(String.raw`\[data-theme=["']${escapeRegExp(id)}["']\]\s*\{([\s\S]*?)\}`)
	);
	return match?.[1] ?? null;
}

describe('static/config.json', () => {
	it('liste les dix thèmes dans l’ordre de la référence', () => {
		expect(config.themes.map((theme) => theme.id)).toEqual([...THEME_IDS]);
	});

	it('reprend les noms, couleurs et le défaut de la référence', () => {
		expect(config.themes.map((theme) => theme.name)).toEqual(THEMES.map((theme) => theme.name));
		expect(config.themes.map((theme) => theme.color)).toEqual(THEMES.map((theme) => theme.color));
		expect(config.themes.filter((theme) => theme.default).map((theme) => theme.id)).toEqual(['dark']);
	});

	it('correspond au catalogue typé', () => {
		expect(
			THEMES.map(({ id, name, color }) => ({ id: id as string, name, color }))
		).toEqual(config.themes.map(({ id, name, color }) => ({ id, name, color })));
	});
});

describe('feuilles de thème', () => {
	it('existe une feuille par identifiant et elle porte le bon sélecteur', () => {
		for (const id of THEME_IDS) {
			expect(themeBlock(id), `static/themes/${id}.css`).not.toBeNull();
		}
	});

	it('surcharge tous les tokens de couleur, le mode et l’ombre', () => {
		for (const id of THEME_IDS) {
			const block = themeBlock(id) ?? '';
			for (const token of REQUIRED_TOKENS) {
				expect(block, `${id} : ${token}`).toContain(`${token}:`);
			}
			expect(block, `${id} : color-scheme`).toMatch(/color-scheme:\s*(dark|light);/);
		}
	});

	it('ne contient aucune couleur en dur dans les composants', () => {
		const files = readdirRecursive('../../src');

		for (const file of files) {
			if (
				file.includes('/static/themes/') ||
				file.endsWith('/src/lib/styles/tokens.css') ||
				// Couches primitive/sémantique/cinéma : ce sont des palettes.
				file.includes('/src/lib/styles/tokens/') ||
				file.endsWith('/src/lib/theme/themes.ts') ||
				// Parseur de couleurs : contient la syntaxe CSS, pas des couleurs.
				file.endsWith('/src/lib/theme/contrast.ts') ||
				// Amorce de thème avant hydratation : seule couleur statique admise.
				file.endsWith('/src/app.html')
			) {
				continue;
			}

			const source = readFileSync(file, 'utf8');
			expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
			expect(source, file).not.toMatch(/\brgba?\(/);
			expect(source, file).not.toMatch(/\bhsla?\(/);
		}
	});

	it('utilise --color-accent-text pour le texte, --color-accent pour les aplats', () => {
		const files = readdirRecursive('../../src').filter(
			(file) =>
				!file.includes('/static/themes/') &&
				!file.endsWith('/src/lib/styles/tokens.css') &&
				!file.endsWith('/src/lib/theme/themes.ts')
		);

		let accentTextUsages = 0;
		for (const file of files) {
			const source = readFileSync(file, 'utf8');
			// `color:` seul ; `border-color:`, `background-color:` et `background:` restent des aplats.
			expect(source, file).not.toMatch(/(?<![-a-z])color:\s*var\(--color-accent\)\s*;/);
			accentTextUsages += source.match(/--color-accent-text/g)?.length ?? 0;
		}

		expect(accentTextUsages).toBeGreaterThan(0);
	});
});

function readdirRecursive(path: string): string[] {
	const url = fileURLToPath(new URL(path, import.meta.url));
	return Array.from(new Bun.Glob('**/*.{svelte,ts,js,css,html}').scanSync({ cwd: url })).map(
		(file) => `${url}/${file}`
	);
}
