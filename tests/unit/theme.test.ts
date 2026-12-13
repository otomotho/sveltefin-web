import { describe, expect, it } from 'bun:test';
import {
	applyTheme,
	AUTO_THEME,
	persistTheme,
	prefersLightTheme,
	readStoredTheme,
	readTheme,
	resolveInitialTheme,
	resolveTheme,
	THEME_IDS,
	THEME_STORAGE_KEY,
	toggleTheme,
	watchSystemTheme,
	type Theme
} from '#lib/theme.js';

describe('resolveTheme', () => {
	it('préfère un choix explicite au thème système', () => {
		expect(resolveTheme('catppuccin-mocha', true)).toBe('catppuccin-mocha');
		expect(resolveTheme('light', false)).toBe('light');
	});

	it('suit prefers-color-scheme quand le choix explicite est auto', () => {
		expect(resolveTheme(AUTO_THEME, true)).toBe('light');
		expect(resolveTheme(AUTO_THEME, false)).toBe('dark');
	});

	it('a un défaut sombre sans choix, même si le système préfère le clair', () => {
		// Défaut de l'expérience cinéma : le système ne l'emporte plus tant que
		// l'utilisateur n'a pas choisi `auto` ou un thème explicite.
		expect(resolveTheme(null, true)).toBe('dark');
		expect(resolveTheme(null, false)).toBe('dark');
	});

	it('retombe sur le défaut du serveur quand le système est inconnu', () => {
		expect(resolveTheme(AUTO_THEME, null, 'catppuccin-mocha')).toBe('catppuccin-mocha');
		expect(resolveTheme(null, null, 'wmc')).toBe('wmc');
	});

	it('ignore une valeur stockée inconnue', () => {
		expect(resolveTheme('sepia', false)).toBe('dark');
		expect(resolveTheme('', true)).toBe('dark');
		expect(resolveTheme('sepia', null, 'purplehaze')).toBe('purplehaze');
	});

	it('utilise dark comme défaut serveur implicite', () => {
		expect(resolveTheme(null, null)).toBe('dark');
	});
});

describe('resolveInitialTheme', () => {
	it('reste compatible avec l’ancienne signature', () => {
		expect(resolveInitialTheme('light', false)).toBe('light');
		expect(resolveInitialTheme(null, false)).toBe('dark');
		expect(resolveInitialTheme(null, true)).toBe('dark');
		expect(resolveInitialTheme('sepia', true)).toBe('dark');
	});
});

describe('toggleTheme', () => {
	it('bascule entre les deux thèmes neutres', () => {
		expect(toggleTheme('dark')).toBe('light');
		expect(toggleTheme('light')).toBe('dark');
	});

	it('bascule depuis n’importe quel thème selon son mode', () => {
		expect(toggleTheme('catppuccin-mocha')).toBe('light');
		expect(toggleTheme('catppuccin-latte')).toBe('dark');
		expect(toggleTheme('appletv')).toBe('dark');
		expect(toggleTheme('wmc')).toBe('light');
	});
});

describe('applyTheme', () => {
	it('pose un attribut explicite sur html', () => {
		applyTheme('light');
		expect(document.documentElement.dataset.theme).toBe('light');

		applyTheme('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
	});

	it('applique un thème de la référence', () => {
		applyTheme('catppuccin-mocha');
		expect(document.documentElement.dataset.theme).toBe('catppuccin-mocha');
	});

	it('met à jour meta[name=theme-color]', () => {
		const meta = document.createElement('meta');
		meta.setAttribute('name', 'theme-color');
		document.head.append(meta);

		try {
			applyTheme('catppuccin-mocha');
			expect(meta.getAttribute('content')).toBe('#1e1e2e');

			applyTheme('appletv');
			expect(meta.getAttribute('content')).toBe('#bcbcbc');
		} finally {
			meta.remove();
		}
	});

	it('ne casse pas quand la meta theme-color est absente', () => {
		expect(() => applyTheme('dark')).not.toThrow();
	});
});

describe('readTheme', () => {
	it('lit l’attribut explicite en priorité', () => {
		applyTheme('dark');
		expect(readTheme()).toBe('dark');

		document.documentElement.dataset.theme = 'catppuccin-latte';
		expect(readTheme()).toBe('catppuccin-latte');
	});

	it('suit la préférence système en l’absence d’attribut', () => {
		document.documentElement.removeAttribute('data-theme');
		expect(prefersLightTheme()).toBe(false);
		expect(readTheme()).toBe('dark');
	});

	it('ignore une valeur d’attribut invalide', () => {
		document.documentElement.dataset.theme = 'neon';
		expect(readTheme()).toBe('dark');
	});
});

describe('persistTheme et readStoredTheme', () => {
	it('enregistre le thème sous la clé de la référence (appTheme)', () => {
		persistTheme('light');
		expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
		expect(localStorage.getItem('appTheme')).toBe('light');
		expect(THEME_STORAGE_KEY).toBe('appTheme');
	});

	it('relit un thème de la référence', () => {
		persistTheme('catppuccin-frappe');
		expect(readStoredTheme()).toBe('catppuccin-frappe');
	});

	it('relit auto', () => {
		persistTheme(AUTO_THEME);
		expect(readStoredTheme()).toBe(AUTO_THEME);
	});

	it('ignore une valeur inconnue', () => {
		localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
		expect(readStoredTheme()).toBeNull();
	});

	it('ne casse pas si le stockage est indisponible', () => {
		const storage = {
			getItem: () => {
				throw new Error('mode privé');
			},
			setItem: () => {
				throw new Error('mode privé');
			}
		};
		expect(readStoredTheme(storage)).toBeNull();
		expect(() => persistTheme('dark', storage)).not.toThrow();
	});
});

describe('watchSystemTheme', () => {
	function fakeWindow(matches: boolean) {
		const listeners = new Set<(event: { matches: boolean }) => void>();
		const media = {
			matches,
			media: '(prefers-color-scheme: light)',
			addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
				listeners.add(listener);
			},
			removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
				listeners.delete(listener);
			},
			addListener: (listener: (event: { matches: boolean }) => void) => listeners.add(listener),
			removeListener: (listener: (event: { matches: boolean }) => void) => listeners.delete(listener)
		};
		const win = { matchMedia: () => media } as unknown as Window;
		return {
			win,
			emit(next: boolean) {
				media.matches = next;
				for (const listener of listeners) listener({ matches: next });
			},
			listenerCount: () => listeners.size
		};
	}

	it('prévient quand la préférence système change', () => {
		const { win, emit, listenerCount } = fakeWindow(false);
		const seen: boolean[] = [];

		const stop = watchSystemTheme((prefersLight) => seen.push(prefersLight), win);
		expect(listenerCount()).toBe(1);

		emit(true);
		emit(false);
		expect(seen).toEqual([true, false]);

		stop();
		expect(listenerCount()).toBe(0);
		emit(true);
		expect(seen).toEqual([true, false]);
	});
});

describe('catalogue des thèmes', () => {
	it('expose les dix identifiants de la référence', () => {
		expect(THEME_IDS).toEqual([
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
		]);
	});

	it('ne produit que des thèmes connus', () => {
		const themes: Theme[] = ['dark', 'light', 'appletv', 'wmc'];
		expect(new Set(themes).size).toBe(4);
	});
});

describe('feuille de thème statique', () => {
	it('suit le thème courant quand le lien existe, sans en créer un autre', () => {
		document.head.innerHTML = '<link id="theme-stylesheet" rel="stylesheet" href="themes/dark.css" />';

		applyTheme('light');
		const links = document.head.querySelectorAll('#theme-stylesheet');
		expect(links).toHaveLength(1);
		expect((links[0] as HTMLLinkElement).getAttribute('href')).toBe('themes/light.css');
		expect(document.documentElement.getAttribute('data-theme')).toBe('light');

		applyTheme('catppuccin-mocha');
		expect((links[0] as HTMLLinkElement).getAttribute('href')).toBe('themes/catppuccin-mocha.css');
	});

	it('ne crée pas de feuille hors document réel (tests, aperçus)', () => {
		document.head.innerHTML = '';
		applyTheme('dark');
		expect(document.head.querySelector('#theme-stylesheet')).toBeNull();
	});
});
