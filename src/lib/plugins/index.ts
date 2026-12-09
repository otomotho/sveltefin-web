/**
 * Plugins internes embarqués (voir `types.ts` et ADR-0016).
 *
 * Liste **statique** : chaque composant est importé au build. Aucun chargement
 * dynamique depuis `config.json` — la configuration choisit seulement quels
 * plugins embarqués sont actifs.
 */
import RatingActions from './rating/RatingActions.svelte';
import SimklPending from './simkl/SimklPending.svelte';
import SimklSettings from './simkl/SimklSettings.svelte';
import type { PluginSlotProps, SveltefinPlugin } from './types.js';
import type { Component } from 'svelte';

export const builtinPlugins: readonly SveltefinPlugin[] = [
	{
		id: 'rating',
		description: 'Note par étoiles 1–10, synchronisable avec Simkl (films et séries).',
		slots: {
			'details-actions': RatingActions as unknown as Component<PluginSlotProps>
		}
	},
	{
		id: 'simkl',
		description: 'Relie chaque utilisateur à Simkl et pousse ses notes après une écriture Jellyfin.',
		slots: {
			'details-actions': SimklPending as unknown as Component<PluginSlotProps>,
			'preferences-section': SimklSettings as unknown as Component<PluginSlotProps>
		}
	}
];

export type { PluginSlot, PluginSlotProps, SveltefinPlugin } from './types.js';
