import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const tokens = read('../../src/lib/styles/tokens.css');
const appCss = read('../../src/app.css');
const page = read('../../src/routes/+page.svelte');
const layout = read('../../src/routes/+layout.svelte');
const layoutSources = [
	'../../src/lib/layout/AppShell.svelte',
	'../../src/lib/layout/AppHeader.svelte',
	'../../src/lib/layout/AppDrawer.svelte',
	'../../src/lib/layout/NavLinks.svelte',
	'../../src/lib/layout/ThemeToggle.svelte',
	'../../src/lib/layout/UserArea.svelte',
	'../../src/lib/layout/ConnectionRequired.svelte',
	'../../src/lib/layout/states/ConnectionLoading.svelte',
	'../../src/lib/layout/states/ConnectionSignedOut.svelte',
	'../../src/lib/layout/states/ConnectionForbidden.svelte'
].map(read);

describe('tokens de design', () => {
	it('expose l’échelle d’espacement 4 px', () => {
		for (const px of [4, 8, 12, 16, 24, 32, 48, 64]) {
			expect(tokens).toContain(`--space-${px}: ${px}px;`);
		}
	});

	it('expose l’échelle typographique 12 → 40', () => {
		for (const size of [12, 14, 16, 20, 24, 32, 40]) {
			expect(tokens).toContain(`--font-size-${size}: ${size}px;`);
		}
		expect(tokens).toContain('--line-height-body: 1.4;');
		expect(tokens).toContain('--line-height-tight: 1.2;');
	});

	it('définit les couleurs comme variables, pas en dur', () => {
		for (const name of ['bg', 'surface', 'text', 'text-muted', 'border', 'accent', 'focus']) {
			expect(tokens).toContain(`--color-${name}:`);
		}
	});

	it('fournit un thème clair via préférence système et attribut explicite', () => {
		expect(tokens).toMatch(/@media \(prefers-color-scheme: light\)/);
		expect(tokens).toMatch(/:root:not\(\[data-theme=['"]dark['"]\]\)/);
		expect(tokens).toMatch(/\[data-theme=['"]light['"]\]/);
		expect(tokens).toMatch(/\[data-theme=['"]dark['"]\]/);
		expect(tokens).toContain('color-scheme: dark;');
		expect(tokens).toContain('color-scheme: light;');
	});

	it('dimensionne le shell et respecte les zones sûres iOS', () => {
		expect(tokens).toContain('--header-height: 64px;');
		expect(tokens).toContain('--header-height-tv: 72px;');
		expect(tokens).toContain('--control-min: 44px;');
		expect(tokens).toContain('--control-tv: 56px;');
		expect(tokens).toContain('--drawer-width: 320px;');
		for (const side of ['top', 'right', 'bottom', 'left']) {
			expect(tokens).toContain(`--safe-area-${side}: env(safe-area-inset-${side}, 0px);`);
		}
	});
});

describe('styles globaux', () => {
	it('garde un focus clavier visible', () => {
		expect(appCss).toMatch(/:focus-visible/);
		expect(appCss).toContain('outline: 2px solid var(--color-focus);');
	});

	it('respecte prefers-reduced-motion', () => {
		expect(appCss).toContain('@media (prefers-reduced-motion: reduce)');
	});
});

describe('composants sans couleur en dur', () => {
	it('la page, le layout et les composants du shell n’utilisent que des tokens', () => {
		for (const source of [page, layout, ...layoutSources]) {
			expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
			expect(source).not.toMatch(/\brgba?\(/);
			expect(source).not.toMatch(/\bhsla?\(/);
		}
	});
});
