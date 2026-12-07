/**
 * Registre des plugins internes — **pur**, sans réseau ni état Svelte.
 *
 * `config.sveltefin.plugins` est une liste d'identifiants. Un identifiant
 * inconnu est ignoré et **signalé** (diagnostic retourné, jamais une
 * exception) : un `config.json` en avance ou fautif ne casse pas le rendu.
 * Une clé absente ou vide donne zéro plugin — le cœur reste alors strictement
 * 1:1 avec la release.
 */
import type { SveltefinPlugin } from './types.js';

export interface EnabledPlugins {
	/** Plugins connus, dans l'ordre déclaré (sans doublon). */
	readonly plugins: readonly SveltefinPlugin[];
	/** Identifiants demandés mais inconnus, dans l'ordre déclaré. */
	readonly ignored: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Lit `config.sveltefin.plugins` sans jamais faire confiance au JSON. */
function pluginIds(config: unknown): unknown[] {
	if (!isRecord(config) || !isRecord(config.sveltefin)) return [];
	const plugins = config.sveltefin.plugins;
	return Array.isArray(plugins) ? plugins : [];
}

export function enabledPlugins(
	config: unknown,
	available: readonly SveltefinPlugin[]
): EnabledPlugins {
	const requested = pluginIds(config)
		.filter((id): id is string => typeof id === 'string')
		.map((id) => id.trim())
		.filter(Boolean);

	if (requested.length === 0) return { plugins: [], ignored: [] };

	const byId = new Map(available.map((plugin) => [plugin.id, plugin]));
	const seen = new Set<string>();
	const plugins: SveltefinPlugin[] = [];
	const ignored: string[] = [];

	for (const id of requested) {
		if (seen.has(id)) continue;
		seen.add(id);

		const plugin = byId.get(id);
		if (plugin) plugins.push(plugin);
		else ignored.push(id);
	}

	return { plugins, ignored };
}
