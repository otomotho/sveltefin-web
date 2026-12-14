import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('couche de design Aurora Cinema', () => {
	it('déclare ses tokens dans une couche dédiée et l’importe depuis les tokens globaux', () => {
		const path = join(ROOT, 'src/lib/styles/tokens/aurora.css');
		expect(existsSync(path)).toBe(true);

		const aurora = read('src/lib/styles/tokens/aurora.css');
		for (const token of [
			'--sf-aurora-coral',
			'--sf-aurora-rose',
			'--sf-aurora-violet',
			'--sf-aurora-indigo',
			'--sf-aurora-gradient',
			'--sf-glass-bg',
			'--sf-glass-blur',
			'--sf-font-display',
			'--sf-radius-lg'
		]) {
			expect(aurora).toContain(token);
		}

		expect(read('src/lib/styles/tokens.css')).toContain("@import './tokens/aurora.css';");
	});

	it('relie le shell, le login, l’accueil et les cartes média à la couche', () => {
		expect(read('src/lib/layout/AppShell.svelte')).toContain('class="ambient"');
		expect(read('src/app.css')).toContain('@keyframes sf-rise');
		expect(read('src/lib/login/LoginPage.svelte')).toContain('--sf-aurora');
		expect(read('src/lib/home/HomeBillboard.svelte')).toContain('--sf-aurora');
		expect(read('src/lib/home/HomeSection.svelte')).toContain('--sf-aurora');
		expect(read('src/lib/ui/media-card/MediaCard.svelte')).toContain('--sf-aurora');
		expect(read('src/lib/layout/AppHeader.svelte')).toContain('--sf-glass-bg');
	});
});
