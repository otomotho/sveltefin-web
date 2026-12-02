import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Svelte 5 runes partout, y compris dans les futurs composants.
				runes: true
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: 'index.html'
			}),
			paths: {
				// Montage fixe du client dans le conteneur Jellyfin (ADR-0001).
				base: '/web',
				// Le build est déposé dans /web : aucun asset ne doit partir de la racine du domaine.
				relative: true
			}
		})
	]
});
