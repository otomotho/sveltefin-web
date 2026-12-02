import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach } from 'vitest';

// jsdom n'implémente pas matchMedia : on simule un système en thème sombre par défaut.
beforeEach(() => {
	window.matchMedia = (query: string): MediaQueryList => {
		const matches = query.includes('prefers-color-scheme: light') ? false : false;
		return {
			matches,
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false
		} as MediaQueryList;
	};
});

afterEach(() => {
	document.documentElement.removeAttribute('data-theme');
	localStorage.clear();
});
