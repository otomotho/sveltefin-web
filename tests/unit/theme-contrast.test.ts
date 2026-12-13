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
	const css = read(`../../static/themes/${id}.css`);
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

/* ------------------------------------------------------------------------- *
 * Couche cinéma (refonte « salle de projection »)
 *
 * Le hero est sombre par construction : ses paires ne dépendent d'aucun thème
 * et sont vérifiées une seule fois, sur les tokens `src/lib/styles/tokens/*`.
 * Le pire backdrop est le blanc pur : un texte ne doit jamais passer sous AA
 * même si l'image derrière la barre d'actions est surexposée.
 * ------------------------------------------------------------------------- */

const TOKEN_LAYERS = ['primitive', 'semantic', 'cinema'] as const;
const tokenSources = TOKEN_LAYERS.map((layer) => read(`../../src/lib/styles/tokens/${layer}.css`));

function declarationsOf(sources: readonly string[]): Map<string, string> {
	const declaration = new Map<string, string>();
	for (const source of sources) {
		const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
		for (const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) {
			declaration.set(match[1], match[2].trim());
		}
	}
	return declaration;
}

const tokenDeclarations = declarationsOf(tokenSources);
const WHITE: RgbaColor = { r: 255, g: 255, b: 255, a: 1 };

function resolveToken(name: string): string {
	let value = tokenDeclarations.get(name);
	if (!value) throw new Error(`token ${name} introuvable`);

	for (let hop = 0; value.startsWith('var(') && hop < 10; hop += 1) {
		const next = value.slice(4, value.indexOf(')')).trim();
		value = tokenDeclarations.get(next);
		if (!value) throw new Error(`token ${next} introuvable (via ${name})`);
	}

	return value.trim();
}

/** oklch (L 0–1, C, H en degrés) → sRGB, formule CSS Color 4. */
function oklchToRgba(value: string): RgbaColor {
	const match = value.match(/^oklch\(\s*([^)]+)\)$/);
	if (!match) throw new Error(`oklch invalide : ${value}`);

	const parts = match[1].split(/[\s/]+/).filter(Boolean);
	const lightness = parts[0].endsWith('%')
		? Number.parseFloat(parts[0]) / 100
		: Number.parseFloat(parts[0]);
	const chroma = Number.parseFloat(parts[1]);
	const hue = (Number.parseFloat(parts[2]) * Math.PI) / 180;

	const a = chroma * Math.cos(hue);
	const b = chroma * Math.sin(hue);

	const l_ = lightness + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = lightness - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = lightness - 0.0894841775 * a - 1.291485548 * b;

	const l = l_ ** 3;
	const m = m_ ** 3;
	const s = s_ ** 3;

	const linear = [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];

	const gamma = (channel: number) => {
		const clamped = Math.min(1, Math.max(0, channel));
		return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
	};

	const [r, g, bChannel] = linear.map((channel) => Math.round(gamma(channel) * 255));
	return { r, g, b: bChannel, a: 1 };
}

function tokenColor(name: string): RgbaColor {
	const value = resolveToken(name);
	return value.startsWith('oklch(') ? oklchToRgba(value) : parseColor(value);
}

interface CinemaPair {
	id: string;
	fg: string;
	bg: string;
	min: number;
	/** Le fond translucide est composé sur du blanc pur (pire backdrop). */
	onWhite?: boolean;
}

const CINEMA_PAIRS: CinemaPair[] = [
	{ id: 'cinema-text-on-scrim', fg: '--sf-cinema-text', bg: '--sf-scrim-bottom', min: 4.5 },
	{ id: 'cinema-muted-on-scrim', fg: '--sf-cinema-muted', bg: '--sf-scrim-bottom', min: 4.5 },
	{ id: 'cinema-accent-on-scrim', fg: '--sf-cinema-accent', bg: '--sf-scrim-bottom', min: 4.5 },
	{ id: 'cinema-danger-on-scrim', fg: '--sf-cinema-danger', bg: '--sf-scrim-bottom', min: 4.5 },
	{ id: 'cinema-focus-on-scrim', fg: '--sf-cinema-focus', bg: '--sf-scrim-bottom', min: 3 },
	{ id: 'cinema-text-on-surface', fg: '--sf-cinema-text', bg: '--sf-cinema-surface', min: 4.5 },
	{
		id: 'cinema-text-on-raised',
		fg: '--sf-cinema-text',
		bg: '--sf-cinema-surface-raised',
		min: 4.5
	},
	{
		id: 'cinema-text-on-glass',
		fg: '--sf-cinema-text',
		bg: '--sf-glass-tint',
		min: 4.5,
		onWhite: true
	},
	{
		id: 'cinema-muted-on-glass',
		fg: '--sf-cinema-muted',
		bg: '--sf-glass-tint',
		min: 4.5,
		onWhite: true
	},
	{
		id: 'cinema-text-on-glass-fallback',
		fg: '--sf-cinema-text',
		bg: '--sf-glass-fallback',
		min: 4.5
	}
];

function cinemaContrast(pair: CinemaPair): number {
	const backdrop = tokenColor(pair.bg);
	const background = pair.onWhite ? compose(backdrop, WHITE) : backdrop;
	return contrastRatio(tokenColor(pair.fg), background);
}

describe('contour de contrôle (WCAG 1.4.11)', () => {
	/** Déclaration brute d'un token dans le bloc d'un thème. */
	function declarationOf(id: string, token: string): string {
		const css = read(`../../static/themes/${id}.css`);
		const block = css.match(
			new RegExp(
				String.raw`\[data-theme=["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']\]\s*\{([\s\S]*?)\}`
			)
		);
		if (!block) throw new Error(`bloc [data-theme='${id}'] introuvable`);
		const found = block[1].match(new RegExp(`${token}\\s*:\\s*([^;]+);`));
		if (!found) throw new Error(`${id} : ${token} manquant`);
		return found[1].trim();
	}

	it('tient 3:1 sur la surface dans les dix thèmes (bordure de champ ≠ séparateur)', () => {
		for (const id of THEME_IDS) {
			const palette = paletteOf(id);
			const ratio = contrastRatio(
				parseColor(declarationOf(id, '--color-border-control')),
				parseColor(palette.surface)
			);
			expect(ratio, `${id} : --color-border-control sur surface`).toBeGreaterThanOrEqual(3);
		}
	});
});

describe('tokens cinéma : trois couches', () => {
	it('déclare les primitives en oklch', () => {
		const primitives = read('../../src/lib/styles/tokens/primitive.css');

		expect(primitives).toContain('--sf-ink-1000: oklch(');
		expect(primitives).toMatch(/--sf-ink-\d+: oklch\(/);
		expect(primitives).toContain('--sf-paper: oklch(');
		expect(primitives).toContain('--sf-accent: oklch(');
	});

	it('documente le pont sémantique vers les tokens de thème', () => {
		const semantic = read('../../src/lib/styles/tokens/semantic.css');

		for (const [usage, themeToken] of [
			['--sf-bg', '--color-bg'],
			['--sf-surface', '--color-surface'],
			['--sf-text', '--color-text'],
			['--sf-border', '--color-border']
		] as const) {
			expect(semantic).toContain(`${usage}: var(${themeToken})`);
		}
		expect(semantic).toContain('--sf-overlay:');
	});

	it('expose les tokens cinéma demandés (scrim, verre, élévation, mouvement)', () => {
		for (const token of [
			'--sf-scrim-top',
			'--sf-scrim-bottom',
			'--sf-glass-tint',
			'--sf-glass-blur',
			'--sf-glass-sat',
			'--sf-glass-border',
			'--sf-elev-1',
			'--sf-elev-2',
			'--sf-elev-3',
			'--sf-dur-fast',
			'--sf-ease-out'
		]) {
			expect(tokenDeclarations.has(token), token).toBe(true);
		}
	});

	it('convertit oklch en sRGB de façon vérifiable', () => {
		const white = oklchToRgba('oklch(1 0 0)');
		expect([white.r, white.g, white.b]).toEqual([255, 255, 255]);

		// Rouge sRGB (CSS Color 4 : oklch(62.8% 0.2577 29.23)).
		const red = oklchToRgba('oklch(0.628 0.2577 29.23)');
		expect(Math.abs(red.r - 255)).toBeLessThanOrEqual(2);
		expect(red.g).toBeLessThanOrEqual(2);
		expect(red.b).toBeLessThanOrEqual(2);
	});

	for (const pair of CINEMA_PAIRS) {
		it(`${pair.id} : ${pair.min}:1 sur le pire backdrop`, () => {
			expect(cinemaContrast(pair)).toBeGreaterThanOrEqual(pair.min);
		});
	}
});
