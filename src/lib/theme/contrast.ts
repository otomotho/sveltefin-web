/** Couleur RGBA non prémultipliée, composantes 0–255 et alpha 0–1. */
export interface RgbaColor {
	r: number;
	g: number;
	b: number;
	a: number;
}

const TRANSPARENT: RgbaColor = { r: 0, g: 0, b: 0, a: 0 };

/**
 * Lit une couleur CSS utilisée par les thèmes : `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`, `rgb()` / `rgba()` en syntaxe virgule ou espace (`/` pour l'alpha).
 * Les pourcentages de canaux et d'alpha sont acceptés.
 */
export function parseColor(value: string): RgbaColor {
	const input = value.trim().toLowerCase();

	if (input === 'transparent') return TRANSPARENT;
	if (input === 'black') return { r: 0, g: 0, b: 0, a: 1 };
	if (input === 'white') return { r: 255, g: 255, b: 255, a: 1 };

	if (input.startsWith('#')) {
		let hex = input.slice(1);
		if (hex.length === 3 || hex.length === 4) {
			hex = [...hex].map((character) => character + character).join('');
		}
		if (hex.length !== 6 && hex.length !== 8) {
			throw new Error(`couleur hexadécimale invalide : ${value}`);
		}
		const channel = (offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16);
		return {
			r: channel(0),
			g: channel(2),
			b: channel(4),
			a: hex.length === 8 ? channel(6) / 255 : 1
		};
	}

	const match = input.match(/^rgba?\(([^)]+)\)$/);
	if (!match) throw new Error(`couleur CSS non prise en charge : ${value}`);

	const parts = match[1]
		.split(/[\s,/]+/)
		.map((part) => part.trim())
		.filter(Boolean);
	if (parts.length < 3) throw new Error(`couleur CSS incomplète : ${value}`);

	const channel = (part: string) =>
		part.endsWith('%') ? (Number.parseFloat(part) / 100) * 255 : Number.parseFloat(part);
	const alpha = (part: string) =>
		part.endsWith('%') ? Number.parseFloat(part) / 100 : Number.parseFloat(part);

	return {
		r: channel(parts[0]),
		g: channel(parts[1]),
		b: channel(parts[2]),
		a: parts.length > 3 ? alpha(parts[3]) : 1
	};
}

/** Composition alpha standard : `top` posé sur `bottom`. */
export function composite(top: RgbaColor, bottom: RgbaColor): RgbaColor {
	const alpha = top.a + bottom.a * (1 - top.a);
	if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };

	return {
		r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
		g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
		b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
		a: alpha
	};
}

/** Luminance relative WCAG 2.1 d'une couleur opaque. */
export function relativeLuminance(color: RgbaColor): number {
	const linear = (channel: number) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};

	return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/**
 * Ratio de contraste WCAG entre deux couleurs. La couleur de premier plan est
 * composée sur le fond quand elle porte un alpha (ex. `rgba(255, 255, 255, 0.7)`).
 */
export function contrastRatio(
	foreground: RgbaColor | string,
	background: RgbaColor | string
): number {
	const rawForeground = typeof foreground === 'string' ? parseColor(foreground) : foreground;
	const rawBackground = typeof background === 'string' ? parseColor(background) : background;

	const opaqueBackground =
		rawBackground.a < 1 ? composite(rawBackground, { r: 255, g: 255, b: 255, a: 1 }) : rawBackground;
	const opaqueForeground =
		rawForeground.a < 1 ? composite(rawForeground, opaqueBackground) : rawForeground;

	const lighter = Math.max(relativeLuminance(opaqueForeground), relativeLuminance(opaqueBackground));
	const darker = Math.min(relativeLuminance(opaqueForeground), relativeLuminance(opaqueBackground));

	return (lighter + 0.05) / (darker + 0.05);
}
