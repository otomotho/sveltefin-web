/**
 * Contrat des plugins internes de sveltefin.
 *
 * Un plugin est un ajout **hors release** : le cœur reste aligné sur
 * `jellyfin-web@12.4`, et tout comportement supplémentaire vit ici, activé par
 * `config.json` (`sveltefin.plugins`). Ce ne sont pas des plugins tiers
 * installables : la liste est statique et le composant est importé au build,
 * jamais chargé depuis la configuration (une config ne doit pas exécuter de
 * code arbitraire).
 */
import type { Component } from 'svelte';

import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';

/** Points d'extension rendus par le cœur. Un seul slot pour l'instant. */
export type PluginSlot = 'details-actions';

/** Props fournies par le slot : le plugin ne lit pas d'état global du cœur. */
export interface PluginSlotProps {
	readonly item: BaseItemDto;
	readonly client: JellyfinApiClient | null;
	readonly userId: string | null;
}

export interface SveltefinPlugin {
	readonly id: string;
	readonly description: string;
	readonly slot: PluginSlot;
	readonly component: Component<PluginSlotProps>;
}
