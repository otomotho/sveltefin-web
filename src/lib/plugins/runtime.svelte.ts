/**
 * État réactif des plugins internes, alimenté une fois au boot par
 * `config.json` (`sveltefin.plugins`). Le rendu (DetailsHero) lit ce module :
 * tant que la config n'est pas chargée, ou si elle est absente, il n'y a aucun
 * plugin — le cœur reste 1:1.
 *
 * `setPluginConfig` et `resetPlugins` existent pour les tests et les harnais :
 * le rendu se vérifie sans fetch.
 */
import { loadWebConfig, type LoadConfigOptions } from '../connection/web-config.js';
import { builtinPlugins } from './index.js';
import { enabledPlugins, type EnabledPlugins } from './registry.js';
import type { SveltefinPlugin } from './types.js';

let state = $state.raw<EnabledPlugins>({ plugins: [], ignored: [] });
let webConfig = $state.raw<unknown>(null);
let loaded = false;

export function getPluginState(): EnabledPlugins {
	return state;
}

/** Config brute déjà lue (les plugins y lisent leurs réglages). */
export function getPluginConfig(): unknown {
	return webConfig;
}

/** Applique une config déjà lue (tests, harnais) et marque le chargement fait. */
export function setPluginConfig(
	config: unknown,
	available: readonly SveltefinPlugin[]
): EnabledPlugins {
	webConfig = config;
	state = enabledPlugins(config, available);
	loaded = true;
	return state;
}

/** Réinitialise à « aucun plugin » (tests). */
export function resetPlugins(): void {
	webConfig = null;
	state = { plugins: [], ignored: [] };
	loaded = false;
}

/**
 * Lit `config.json` une seule fois et applique `sveltefin.plugins`.
 * Tolérant : fichier absent ou JSON invalide → aucun plugin.
 */
export async function loadConfiguredPlugins(
	options: LoadConfigOptions = {}
): Promise<EnabledPlugins> {
	if (loaded) return state;

	const config = await loadWebConfig(options);
	// Import statique : le registre et les composants vivent dans le chunk de la
	// route détails (déjà paresseux). Aucun chargement tardif ni injection de
	// CSS scopé dans une tâche longue à l'ouverture de la page.
	return setPluginConfig(config, builtinPlugins);
}
