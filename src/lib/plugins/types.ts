/**
 * Contrat des plugins internes de sveltefin.
 *
 * Un plugin est un ajout **hors release** : le cœur reste aligné sur
 * `jellyfin-web@12.4`, et tout comportement supplémentaire vit ici, activé par
 * `config.json` (`sveltefin.plugins`). Ce ne sont pas des plugins tiers
 * installables : la liste est statique et les composants sont importés au
 * build, jamais chargés depuis la configuration (une config ne doit pas
 * exécuter de code arbitraire).
 */
import type { Component } from 'svelte';

import type { BaseItemDto, JellyfinApiClient } from '../api/index.js';

/** Points d'extension rendus par le cœur. */
export type PluginSlot = 'details-actions' | 'preferences-section';

/**
 * Props communes aux slots. `details-actions` reçoit l'item et le client ;
 * `preferences-section` ne reçoit que l'utilisateur courant.
 */
export interface PluginSlotProps {
	readonly item?: BaseItemDto;
	readonly client?: JellyfinApiClient | null;
	readonly userId?: string | null;
}

export interface SveltefinPlugin {
	readonly id: string;
	readonly description: string;
	/** Un plugin peut rendre dans plusieurs slots (ex. Simkl : détails + préférences). */
	readonly slots: Partial<Record<PluginSlot, Component<PluginSlotProps>>>;
}
