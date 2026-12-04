/**
 * Plugins client (#72) : table de couverture des 15 plugins de la référence et
 * sonde de démarrage. Décision et limites : `docs/adr/0013-plugins-client.md`.
 */
export {
	CLIENT_PLUGIN_COVERAGE,
	REFERENCE_PLUGIN_SPECS,
	classifyPluginSpecs,
	isNativeCovered,
	isReferencePlugin,
	pluginSpecKey,
	type ClientPluginCoverage,
	type ClientPluginKind,
	type ClientPluginStatus,
	type PluginSpecClassification,
	type PluginSpecStatus
} from './coverage.js';
export {
	buildClientPluginMessage,
	classifySources,
	reportClientPlugins,
	resetClientPluginReporting,
	type ClientPluginDiagnostic,
	type ClientPluginSource,
	type ReportClientPluginsOptions
} from './report.js';
