/**
 * Diagnostic de démarrage des plugins client (#72, ADR-0013).
 *
 * Le client ne charge **aucun** module de plugin : ni `config.json.plugins`, ni
 * `window.NativeShell.getPlugins()`. Cette sonde lit ces deux sources, les classe
 * (couvertes nativement / non supportées / invalides) et émet **un seul** message
 * clair quand quelque chose serait ignoré. Elle ne lève jamais : un `config.json`
 * inconnu, absent ou corrompu ne doit pas empêcher le boot.
 *
 * Coût : chargée par `import()` dynamique après le montage du layout, hors bundle
 * initial. Une requête `config.json` (même origine, `no-store`) au plus.
 */
import { fetchLocalJson } from '#lib/api/index.js';

import {
	classifyPluginSpecs,
	type PluginSpecClassification,
	type PluginSpecStatus
} from './coverage.js';

/** Une source d'entrées de plugins, nommée pour le message. */
export interface ClientPluginSource {
	readonly name: string;
	readonly specs: unknown;
}

export interface ClientPluginDiagnostic {
	readonly entries: readonly (PluginSpecClassification & { readonly source: string })[];
	/** Entrées reconnues comme plugins de la référence (couvertes nativement). */
	readonly native: readonly string[];
	/** Entrées inconnues : ignorées, signalées. */
	readonly unsupported: readonly string[];
	/** Entrées d'un type inexploitable (null, objet, chaîne vide). */
	readonly invalid: readonly string[];
	/** Message à émettre, `null` quand tout est couvert (aucun bruit). */
	readonly message: string | null;
}

const ADR_REFERENCE = 'ADR-0013';

function groupBy(
	entries: readonly (PluginSpecClassification & { readonly source: string })[],
	status: PluginSpecStatus
): string[] {
	return entries.filter((entry) => entry.status === status).map((entry) => entry.spec);
}

/**
 * Message unique destiné à la console. Il nomme les entrées fautives et dit où
 * lire la décision — sans suggérer qu'un plugin va finir par se charger.
 */
export function buildClientPluginMessage(diagnostics: {
	readonly unsupported: readonly string[];
	readonly invalid: readonly string[];
	readonly sources: ReadonlyMap<string, { unsupported: number; invalid: number }>;
}): string | null {
	const parts: string[] = [];

	if (diagnostics.unsupported.length > 0) {
		const bySource = [...diagnostics.sources.entries()]
			.filter(([, counts]) => counts.unsupported > 0)
			.map(([name, counts]) => `${counts.unsupported} via ${name}`)
			.join(', ');
		parts.push(
			`plugin(s) client non supporté(s) ignoré(s) : ${diagnostics.unsupported
				.map((spec) => `« ${spec} »`)
				.join(', ')} (${bySource})`
		);
	}

	if (diagnostics.invalid.length > 0) {
		parts.push(
			`${diagnostics.invalid.length} entrée(s) de plugin invalide(s) ignorée(s) : ${diagnostics.invalid
				.map((spec) => `« ${spec} »`)
				.join(', ')}`
		);
	}

	if (parts.length === 0) return null;

	return [
		`[sveltefin-web] ${parts.join(' ; ')}.`,
		`Aucun module de plugin n'est chargé : les 15 plugins de jellyfin-web sont réimplémentés nativement et le mécanisme registerPlugin/pluginManager n'existe pas (${ADR_REFERENCE}).`,
		'Les pages de configuration des plugins serveur restent disponibles en iframe (#60).'
	].join(' ');
}

/** Classe des entrées venues de plusieurs sources, sans doublon de nom. */
export function classifySources(sources: readonly ClientPluginSource[]): ClientPluginDiagnostic {
	const entries: (PluginSpecClassification & { source: string })[] = [];

	for (const source of sources) {
		for (const entry of classifyPluginSpecs(source.specs)) {
			entries.push({ ...entry, source: source.name });
		}
	}

	const distinct = (status: PluginSpecStatus) => {
		const seen = new Set<string>();
		const kept: (PluginSpecClassification & { source: string })[] = [];
		for (const entry of entries) {
			if (entry.status !== status || seen.has(entry.spec)) continue;
			seen.add(entry.spec);
			kept.push(entry);
		}
		return kept;
	};

	const unsupportedEntries = distinct('unsupported');
	const invalidEntries = distinct('invalid');
	const bySource = new Map<string, { unsupported: number; invalid: number }>();
	// Les compteurs par source portent sur les occurrences : une même entrée vue
	// dans `config.json` et dans NativeShell est listée une fois mais signalée
	// dans chacune des deux sources.
	for (const entry of entries) {
		const counts = bySource.get(entry.source) ?? { unsupported: 0, invalid: 0 };
		if (entry.status === 'unsupported') counts.unsupported += 1;
		else counts.invalid += 1;
		bySource.set(entry.source, counts);
	}

	const unsupported = unsupportedEntries.map((entry) => entry.spec);
	const invalid = invalidEntries.map((entry) => entry.spec);

	return {
		entries,
		native: groupBy(entries, 'native'),
		unsupported,
		invalid,
		message: buildClientPluginMessage({ unsupported, invalid, sources: bySource })
	};
}

/** `config.json.plugins` ; `null` si le fichier ou la clé manquent. */
async function loadConfigPlugins(): Promise<unknown> {
	const config = await fetchLocalJson<Record<string, unknown>>('config.json');
	const plugins = config?.plugins;
	return Array.isArray(plugins) ? plugins : null;
}

interface NativeShellLike {
	getPlugins?: () => unknown;
}

function nativeShellPlugins(): unknown {
	try {
		const shell = (globalThis as { window?: { NativeShell?: NativeShellLike } }).window
			?.NativeShell;
		if (!shell || typeof shell.getPlugins !== 'function') return null;
		const plugins = shell.getPlugins();
		return Array.isArray(plugins) ? plugins : null;
	} catch {
		// Un shell natif qui jette à l'init ne doit pas empêcher le boot.
		return null;
	}
}

export interface ReportClientPluginsOptions {
	/** Remplace la lecture de `config.json` (tests, harnais). */
	readonly loadConfigPlugins?: () => Promise<unknown>;
	/** Remplace la lecture de `window.NativeShell.getPlugins()` (tests). */
	readonly nativeShellPlugins?: () => unknown;
	/** Remplace `console.warn` (tests). */
	readonly warn?: (message: string) => void;
	/** Réémet le message même si un précédent rapport a déjà eu lieu. */
	readonly force?: boolean;
}

let alreadyReported = false;

/** Réarme l'émission unique (tests, rechargement à chaud). */
export function resetClientPluginReporting(): void {
	alreadyReported = false;
}

/**
 * Sonde de démarrage. Ne lève jamais, ne bloque pas le rendu : elle est appelée
 * après le montage et son échec est silencieux.
 */
export async function reportClientPlugins(
	options: ReportClientPluginsOptions = {}
): Promise<ClientPluginDiagnostic> {
	const readConfig = options.loadConfigPlugins ?? loadConfigPlugins;
	const readNativeShell = options.nativeShellPlugins ?? nativeShellPlugins;

	const [configSpecs, shellSpecs] = await Promise.all([
		readConfig().catch(() => null),
		Promise.resolve()
			.then(readNativeShell)
			.catch(() => null)
	]);

	const diagnostics = classifySources(
		[
			{ name: 'config.json', specs: configSpecs },
			{ name: 'NativeShell', specs: shellSpecs }
		].filter((source) => source.specs !== null)
	);

	if (diagnostics.message && (!alreadyReported || options.force)) {
		alreadyReported = true;
		(options.warn ?? console.warn)(diagnostics.message);
	}

	return diagnostics;
}
