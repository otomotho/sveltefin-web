/**
 * Plugins internes embarqués (voir `types.ts` et ADR-0016).
 *
 * Liste **statique** : chaque composant est importé au build. Aucun chargement
 * dynamique depuis `config.json` — la configuration choisit seulement quels
 * plugins embarqués sont actifs.
 */
import RatingActions from './rating/RatingActions.svelte';
import type { SveltefinPlugin } from './types.js';

export const builtinPlugins: readonly SveltefinPlugin[] = [
	{
		id: 'rating',
		description: 'Note par étoiles 1–10, synchronisable avec Simkl (films et séries).',
		slot: 'details-actions',
		component: RatingActions
	}
];

export type { PluginSlot, PluginSlotProps, SveltefinPlugin } from './types.js';
