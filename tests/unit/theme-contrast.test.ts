import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { contrastRatio, parseColor, type RgbaColor } from '#lib/theme.js';
import { THEME_IDS } from '#lib/theme.js';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const TOKENS = [
	'bg',
	'surface',
	'surface-raised',
	'border',
	'text',
	'text-muted',
	'accent',
	'accent-soft',
	'on-accent',
	'focus'
] as const;

type Token = (typeof TOKENS)[number];
type Palette = Record<Token, string>;

function paletteOf(id: string): Palette {
	const css = read(`../../src/themes/${id}.css`);
	const match = css.match(
		new RegExp(String.raw`\[data-theme=["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']\]\s*\{([\s\S]*?)\}`)
	);
	if (!match) throw new Error(`bloc [data-theme='${id}'] introuvable`);

	const declaration = new Map<string, string>();
	for (const line of match[1].split(';')) {
		const [name, ...value] = line.split(':');
		if (!name?.trim().startsWith('--')) continue;
		declaration.set(name.trim().replace('--', ''), value.join(':').trim());
	}

	return Object.fromEntries(
		TOKENS.map((token) => {
			const value = declaration.get(`color-${token}`) ?? declaration.get(token);
			if (!value) throw new Error(`${id} : token --color-${token} manquant`);
			return [token, value];
		})
	) as Palette;
}

interface Pair {
	id: string;
	fg: Token;
	bg: Token;
	min: number;
	/** La surface translucide est composée sur ce token avant comparaison. */
	overlayOn?: Token;
}

const PAIRS: Pair[] = [
	{ id: 'text-on-bg', fg: 'text', bg: 'bg', min: 4.5 },
	{ id: 'text-on-surface', fg: 'text', bg: 'surface', min: 4.5 },
	{ id: 'text-on-raised', fg: 'text', bg: 'surface-raised', min: 4.5 },
	{ id: 'muted-on-bg', fg: 'text-muted', bg: 'bg', min: 4.5 },
	{ id: 'muted-on-surface', fg: 'text-muted', bg: 'surface', min: 4.5 },
	{ id: 'muted-on-raised', fg: 'text-muted', bg: 'surface-raised', min: 4.5 },
	{ id: 'accent-on-bg', fg: 'accent', bg: 'bg', min: 4.5 },
	{ id: 'accent-on-surface', fg: 'accent', bg: 'surface', min: 4.5 },
	{ id: 'accent-on-raised', fg: 'accent', bg: 'surface-raised', min: 4.5 },
	{ id: 'focus-on-bg', fg: 'focus', bg: 'bg', min: 3 },
	{ id: 'focus-on-surface', fg: 'focus', bg: 'surface', min: 3 },
	{ id: 'focus-on-raised', fg: 'focus', bg: 'surface-raised', min: 3 },
	{ id: 'on-accent-on-accent', fg: 'on-accent', bg: 'accent', min: 4.5 },
	{ id: 'text-on-accent-soft', fg: 'text', bg: 'accent-soft', min: 4.5, overlayOn: 'surface' },
	{ id: 'accent-on-accent-soft', fg: 'accent', bg: 'accent-soft', min: 4.5, overlayOn: 'surface' }
];

/**
 * Paires de la référence qui échouent AA, relevées sans correction silencieuse.
 * Toute évolution de la liste (réussite inattendue ou nouvelle régression) casse le test.
 */
const REFERENCE_DEVIATIONS: Record<string, string[]> = {
	appletv: [
		'accent-on-bg',
		'focus-on-bg',
		'accent-on-surface',
		'focus-on-surface',
		'accent-on-raised',
		'focus-on-raised',
		'accent-on-accent-soft'
	],
	blueradiance: ['accent-on-bg'],
	'catppuccin-latte': [
		'accent-on-bg',
		'focus-on-bg',
		'accent-on-surface',
		'focus-on-surface',
		'accent-on-raised',
		'focus-on-raised',
		'accent-on-accent-soft'
	],
	'catppuccin-frappe': [],
	'catppuccin-macchiato': [],
	'catppuccin-mocha': [],
	dark: ['accent-on-accent-soft'],
	light: [
		'accent-on-bg',
		'focus-on-bg',
		'accent-on-surface',
		'focus-on-surface',
		'accent-on-raised',
		'focus-on-raised',
		'accent-on-accent-soft'
	],
	purplehaze: [],
	wmc: ['accent-on-bg', 'accent-on-accent-soft']
};

function pairContrast(palette: Palette, pair: Pair): number {
	const backdrop = parseColor(palette[pair.bg]);
	const background = pair.overlayOn
		? compose(backdrop, parseColor(palette[pair.overlayOn]))
		: backdrop;
	return contrastRatio(parseColor(palette[pair.fg]), background);
}

/** Alpha-over : `top` posé sur `bottom`. */
function compose(top: RgbaColor, bottom: RgbaColor): RgbaColor {
	const alpha = top.a + bottom.a * (1 - top.a);
	if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
	return {
		r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
		g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
		b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
		a: alpha
	};
}

describe('contraste AA des dix thèmes', () => {
	it('vérifie au moins dix paires par thème', () => {
		expect(PAIRS.length).toBeGreaterThanOrEqual(10);
		expect(THEME_IDS).toHaveLength(10);
	});

	for (const id of THEME_IDS) {
		it(`${id} : seules les déviations documentées de la référence échouent`, () => {
			const palette = paletteOf(id);
			const failures = PAIRS.filter((pair) => pairContrast(palette, pair) < pair.min).map(
				(pair) => pair.id
			);

			expect([...failures].sort()).toEqual([...REFERENCE_DEVIATIONS[id]].sort());
		});

		it(`${id} : les paires texte/fond passent AA`, () => {
			const palette = paletteOf(id);
			for (const pair of PAIRS.filter((candidate) =>
				candidate.id.startsWith('text-on-') || candidate.id.startsWith('muted-on-')
			)) {
				expect(pairContrast(palette, pair), `${id} ${pair.id}`).toBeGreaterThanOrEqual(pair.min);
			}
		});
	}
});
