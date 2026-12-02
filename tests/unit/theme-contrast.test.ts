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
	'accent-text',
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
	{ id: 'accent-text-on-bg', fg: 'accent-text', bg: 'bg', min: 4.5 },
	{ id: 'accent-text-on-surface', fg: 'accent-text', bg: 'surface', min: 4.5 },
	{ id: 'accent-text-on-raised', fg: 'accent-text', bg: 'surface-raised', min: 4.5 },
	{ id: 'focus-on-bg', fg: 'focus', bg: 'bg', min: 3 },
	{ id: 'focus-on-surface', fg: 'focus', bg: 'surface', min: 3 },
	{ id: 'focus-on-raised', fg: 'focus', bg: 'surface-raised', min: 3 },
	{ id: 'on-accent-on-accent', fg: 'on-accent', bg: 'accent', min: 4.5 },
	{ id: 'text-on-accent-soft', fg: 'text', bg: 'accent-soft', min: 4.5, overlayOn: 'surface' }
];

/**
 * Paires non textuelles : `--color-accent` ne sert qu'aux aplats et aux bordures.
 * Le texte accentué passe par `--color-accent-text` (paires exigées ci-dessus).
 * Toute exemption doit être justifiée ici ; les ratios restent dans docs/THEMES.md.
 */
const DECORATIVE_EXEMPTIONS: ReadonlyArray<{ id: string; reason: string }> = [
	{
		id: 'accent-on-bg',
		reason: 'Aplat/bordure uniquement (pilule active, focus de bordure) : jamais du texte.'
	},
	{
		id: 'accent-on-surface',
		reason: 'Aplat/bordure uniquement : jamais du texte sur une surface.'
	},
	{
		id: 'accent-on-raised',
		reason: 'Aplat/bordure uniquement : jamais du texte sur une surface surélevée.'
	},
	{
		id: 'accent-on-accent-soft',
		reason:
			'Ancien avatar/initiales ; remplacé par --color-text sur accent-soft. Plus aucun texte accent sur ce fond.'
	}
];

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

	it('documente chaque paire décorative exemptée avec sa justification', () => {
		const required = new Set(PAIRS.map((pair) => pair.id));
		const exempted = DECORATIVE_EXEMPTIONS.map((exemption) => exemption.id);

		expect(new Set(exempted).size).toBe(exempted.length);
		for (const exemption of DECORATIVE_EXEMPTIONS) {
			expect(exemption.reason.length, exemption.id).toBeGreaterThan(20);
			expect(required.has(exemption.id), exemption.id).toBe(false);
		}
		expect(DECORATIVE_EXEMPTIONS.map((exemption) => exemption.id)).toEqual([
			'accent-on-bg',
			'accent-on-surface',
			'accent-on-raised',
			'accent-on-accent-soft'
		]);
	});

	for (const id of THEME_IDS) {
		it(`${id} : toutes les paires de texte et de contrôle passent AA`, () => {
			const palette = paletteOf(id);
			const failures = PAIRS.filter((pair) => pairContrast(palette, pair) < pair.min);

			expect(
				failures.map((pair) => `${pair.id} (${pairContrast(palette, pair).toFixed(2)})`)
			).toEqual([]);
		});
	}
});
