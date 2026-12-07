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
import { enabledPlugins, type EnabledPlugins } from './registry.js';
import type { SveltefinPlugin } from './types.js';

let state = $state.raw<EnabledPlugins>({ plugins: [], ignored: [] });
let loaded = false;

export function getPluginState(): EnabledPlugins {
	return state;
}

/** Applique une config déjà lue (tests, harnais) et marque le chargement fait. */
export function setPluginConfig(
	config: unknown,
	available: readonly SveltefinPlugin[]
): EnabledPlugins {
	state = enabledPlugins(config, available);
	loaded = true;
	return state;
}

/** Réinitialise à « aucun plugin » (tests). */
export function resetPlugins(): void {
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
	// Import dynamique : le code des plugins (et son CSS) reste hors du bundle
	// initial. `index.ts` importe ses composants statiquement ; c'est ce module
	// qui est chargé à la demande, jamais du code venu de la configuration.
	const { builtinPlugins } = await import('./index.js');
	return setPluginConfig(config, builtinPlugins);
}
