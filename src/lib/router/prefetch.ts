/**
 * Préchargement du chunk d'écran au survol / focus d'un lien.
 *
 * L'application route par hash (`#/details?id=…`) : SvelteKit ne voit jamais la
 * navigation, donc `data-sveltekit-preload-data` n'a aucun effet. Le registre
 * d'écrans (`screens.ts`) charge chaque écran par `import()` : on peut lancer ce
 * chargement avant le clic pour que l'écran s'affiche sans attendre son chunk.
 *
 * Le préchargement est paresseux et idempotent : un écran déjà chargé (ou en
 * cours) n'est jamais redemandé, et un échec libère l'entrée pour réessayer.
 */
import { resolveLocation } from './match.js';
import { getScreenEntry } from './screens.js';

const prefetched = new Set<string>();

/**
 * Lance le chargement du chunk de l'écran visé par un lien interne. Sans effet
 * pour une URL externe, une route inconnue ou un écran déjà demandé.
 */
export function prefetchHref(href: string | null | undefined): void {
	if (!href || !href.startsWith('#/')) return;

	const resolution = resolveLocation(href);
	if (resolution.kind !== 'route') return;

	const id = resolution.route.id;
	if (prefetched.has(id)) return;

	const entry = getScreenEntry(id);
	if (!entry) return;

	prefetched.add(id);
	void entry.load().catch(() => {
		prefetched.delete(id);
	});
}
