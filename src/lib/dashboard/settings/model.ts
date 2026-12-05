// Modèle de l'écran « Général » (/#/dashboard/settings).
//
// Référence : `jellyfin-web@4be956d`,
// `src/apps/dashboard/routes/settings/index.tsx`. La référence charge
// `GET /System/Configuration` + `GET /Localization/Options`, édite sept champs
// et renvoie la configuration complète par `POST /System/Configuration` — elle
// ne poste pas un patch partiel.

import type { LocalizationOption, ServerConfiguration } from '#lib/api/index.js';

export interface GeneralSettings {
	serverName: string;
	uiCulture: string;
	cachePath: string;
	metadataPath: string;
	quickConnectAvailable: boolean;
	/** Valeurs saisies telles quelles : un champ vide vaut « défaut serveur » (0). */
	libraryScanFanoutConcurrency: string;
	parallelImageEncodingLimit: string;
}

export interface LanguageOption {
	readonly value: string;
	readonly label: string;
}

/** Valeur entière non négative ; vide ou invalide vaut 0 (comme la référence). */
export function nonNegativeInt(value: string): number {
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function readGeneralSettings(config: ServerConfiguration): GeneralSettings {
	return {
		serverName: config.ServerName ?? '',
		uiCulture: config.UICulture ?? '',
		cachePath: config.CachePath ?? '',
		metadataPath: config.MetadataPath ?? '',
		quickConnectAvailable: config.QuickConnectAvailable === true,
		libraryScanFanoutConcurrency:
			typeof config.LibraryScanFanoutConcurrency === 'number' &&
			config.LibraryScanFanoutConcurrency > 0
				? String(config.LibraryScanFanoutConcurrency)
				: '',
		parallelImageEncodingLimit:
			typeof config.ParallelImageEncodingLimit === 'number' && config.ParallelImageEncodingLimit > 0
				? String(config.ParallelImageEncodingLimit)
				: ''
	};
}

/**
 * Applique les champs édités à la configuration complète. Le reste de l'objet
 * (réglages avancés non exposés par cet écran) est renvoyé intact : le serveur
 * refuse ou ignore une configuration partielle.
 */
export function applyGeneralSettings(
	config: ServerConfiguration,
	settings: GeneralSettings
): ServerConfiguration {
	return {
		...config,
		ServerName: settings.serverName,
		UICulture: settings.uiCulture,
		CachePath: settings.cachePath,
		MetadataPath: settings.metadataPath,
		QuickConnectAvailable: settings.quickConnectAvailable,
		LibraryScanFanoutConcurrency: nonNegativeInt(settings.libraryScanFanoutConcurrency),
		ParallelImageEncodingLimit: nonNegativeInt(settings.parallelImageEncodingLimit)
	};
}

/**
 * Options de langue dédupliquées par code. Le serveur 12.4 renvoie plusieurs
 * lignes pour un même code (`zho` ×5, `por` ×3…) : une `{#each}` clée sur la
 * valeur planterait l'écran (correctif 191).
 *
 * La culture courante est ajoutée si le serveur ne l'expose pas, pour que le
 * select affiche toujours la valeur enregistrée au lieu d'un choix vide.
 */
export function toLanguageOptions(
	options: readonly LocalizationOption[],
	current: string
): LanguageOption[] {
	const seen = new Set<string>();
	const result: LanguageOption[] = [];

	for (const option of options) {
		const value = option.Value ?? '';
		if (!value || seen.has(value)) continue;
		seen.add(value);
		result.push({ value, label: option.Name ?? value });
	}

	if (current && !seen.has(current)) {
		result.unshift({ value: current, label: current });
	}

	return result;
}
