import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `pathname` garde un slash initial sous Windows (`\D:\...`) : fileURLToPath non.
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('couche de design raffinée (Apple HIG)', () => {
	it('déclare des tokens neutres et les importe depuis les tokens globaux', () => {
		const path = join(ROOT, 'src/lib/styles/tokens/refined.css');
		expect(existsSync(path)).toBe(true);

		const refined = read('src/lib/styles/tokens/refined.css');
		for (const token of [
			'--sf-glass-bg',
			'--sf-glass-bg-strong',
			'--sf-glass-border',
			'--sf-radius-lg',
			'--sf-dur-base'
		]) {
			expect(refined).toContain(token);
		}
		expect(refined).not.toMatch(/--sf-(aurora|coral|rose|violet|indigo)/);
		expect(read('src/lib/styles/tokens.css')).toContain("@import './tokens/refined.css';");
	});

	it('retire les effets néon et relie shell, header, login, accueil et cartes aux tokens raffinés', () => {
		expect(read('src/lib/layout/AppShell.svelte')).not.toContain('class="ambient"');
		expect(read('src/app.css')).not.toContain('@keyframes sf-breathe');
		expect(read('src/lib/login/LoginPage.svelte')).toContain('--sf-glass-bg');
		expect(read('src/lib/login/LoginPage.svelte')).not.toContain('--sf-aurora');
		expect(read('src/lib/home/HomeBillboard.svelte')).not.toContain('--sf-aurora');
		expect(read('src/lib/home/HomeSection.svelte')).not.toContain('--sf-aurora');
		expect(read('src/lib/ui/media-card/MediaCard.svelte')).toContain('--sf-shadow-soft');
		expect(read('src/lib/ui/media-card/MediaCard.svelte')).not.toContain('--sf-aurora');
		expect(read('src/lib/layout/AppHeader.svelte')).toContain('--sf-glass-bg');
		expect(read('src/lib/layout/AppHeader.svelte')).not.toContain('--sf-aurora');
	});
});
