/**
 * Modèle des écrans d'administration de la TV en direct (#69).
 *
 * La référence (`jellyfin-web@6d967b1`) est composée de :
 * - `routes/livetv/index.tsx` (statut : tuners, fournisseurs, rafraîchissement) ;
 * - `controllers/livetvtuner.{js,html}` (ajout/édition d'un tuner) ;
 * - `controllers/livetvguideprovider.js` + `components/tvproviders/*` (XMLTV,
 *   Schedules Direct) ;
 * - `routes/livetv/recordings.tsx` (réglages DVR).
 *
 * Ce module ne contient que les transformations pures : libellés de type,
 * capacités conditionnelles du formulaire de tuner, conversion formulaire ↔
 * `TunerHostInfo`, et marges DVR (minutes ↔ secondes).
 */
import type {
	ListingsProviderInfo,
	LiveTvOptions,
	SchedulesDirectCountries,
	TaskInfo,
	TunerHostInfo
} from '#lib/api/index.js';

/* ------------------------------------------------------------------ tuners */

/** `isM3uVariant` de la référence : seul NextPVR publie un tuner de type M3U. */
export function isM3uVariant(type: string | null | undefined): boolean {
	return type === 'nextpvr';
}

/** Libellé de type affiché sur les cartes (`getTunerName` de la référence). */
export function tunerTypeName(type: string | null | undefined): string {
	switch (type?.toLowerCase()) {
		case 'm3u':
			return 'M3U';
		case 'hdhomerun':
			return 'HDHomeRun';
		case 'hauppauge':
			return 'Hauppauge';
		case 'satip':
			return 'DVB';
		default:
			return 'Unknown';
	}
}

export interface TunerCapabilities {
	readonly mayIncludeDrmChannels: boolean;
	readonly supportsTunerIpAddress: boolean;
	readonly supportsFileOrUrl: boolean;
	readonly supportsSelectablePath: boolean;
	readonly supportsUserAgent: boolean;
	readonly supportsFavorites: boolean;
	readonly supportsHwTranscoding: boolean;
	readonly supportsFmp4Container: boolean;
	readonly supportsStreamSharing: boolean;
	readonly supportsStreamLooping: boolean;
	readonly supportsIgnoreDts: boolean;
	readonly supportsReadAtNativeFramerate: boolean;
	readonly supportsTunerCount: boolean;
	readonly supportsFallbackBitrate: boolean;
	readonly supportsSubmit: boolean;
}

/**
 * Champs affichés par type, repris de `onTypeChange` du contrôleur legacy
 * (`livetvtuner.js`) : HDHomeRun publie une adresse IP, M3U un fichier ou une
 * URL et les options de flux ; « Autre » ne peut pas être enregistré.
 */
export function tunerCapabilities(type: string | null | undefined): TunerCapabilities {
	const hdHomeRun = type === 'hdhomerun';
	const m3u = type === 'm3u';

	return {
		mayIncludeDrmChannels: hdHomeRun,
		supportsTunerIpAddress: hdHomeRun,
		supportsFileOrUrl: m3u,
		supportsSelectablePath: m3u,
		supportsUserAgent: m3u,
		supportsFavorites: hdHomeRun,
		supportsHwTranscoding: hdHomeRun,
		supportsFmp4Container: m3u,
		supportsStreamSharing: m3u,
		supportsStreamLooping: m3u,
		supportsIgnoreDts: m3u,
		supportsReadAtNativeFramerate: m3u,
		supportsTunerCount: m3u,
		supportsFallbackBitrate: m3u || hdHomeRun,
		supportsSubmit: type !== 'other'
	};
}

/**
 * État du formulaire de tuner. Les nombres restent des chaînes pour conserver
 * une saisie invalide sans la perdre ; `tunerInfoFromForm` convertit à l'envoi.
 */
export interface TunerForm {
	type: string;
	url: string;
	userAgent: string;
	friendlyName: string;
	deviceId: string;
	tunerCount: string;
	fallbackMaxStreamingBitrate: string;
	importFavoritesOnly: boolean;
	allowHWTranscoding: boolean;
	allowFmp4TranscodingContainer: boolean;
	allowStreamSharing: boolean;
	enableStreamLooping: boolean;
	ignoreDts: boolean;
	readAtNativeFramerate: boolean;
}

/** Valeurs par défaut du HTML de la référence (partage, DTS, fréquence native). */
export const EMPTY_TUNER_FORM: TunerForm = {
	type: '',
	url: '',
	userAgent: '',
	friendlyName: '',
	deviceId: '',
	tunerCount: '0',
	fallbackMaxStreamingBitrate: '30',
	importFavoritesOnly: false,
	allowHWTranscoding: false,
	allowFmp4TranscodingContainer: false,
	allowStreamSharing: true,
	enableStreamLooping: false,
	ignoreDts: true,
	readAtNativeFramerate: true
};

/** Relit un tuner existant (`fillTunerHostInfo` de la référence). */
export function tunerFormFromInfo(info: TunerHostInfo): TunerForm {
	return {
		type: info.Source && isM3uVariant(info.Source) ? info.Source : (info.Type ?? ''),
		url: info.Url ?? '',
		userAgent: info.UserAgent ?? '',
		friendlyName: info.FriendlyName ?? '',
		deviceId: info.DeviceId ?? '',
		tunerCount: info.TunerCount ? String(info.TunerCount) : '0',
		fallbackMaxStreamingBitrate: info.FallbackMaxStreamingBitrate
			? String(info.FallbackMaxStreamingBitrate / 1e6)
			: '30',
		importFavoritesOnly: info.ImportFavoritesOnly ?? false,
		allowHWTranscoding: info.AllowHWTranscoding ?? false,
		allowFmp4TranscodingContainer: info.AllowFmp4TranscodingContainer ?? false,
		allowStreamSharing: info.AllowStreamSharing ?? false,
		enableStreamLooping: info.EnableStreamLooping ?? false,
		ignoreDts: info.IgnoreDts ?? false,
		readAtNativeFramerate: info.ReadAtNativeFramerate ?? false
	};
}

function optionalText(value: string): string | null {
	const trimmed = value.trim();
	return trimmed.length > 0 ? value : null;
}

function positiveInteger(value: string, fallback: number): number {
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function bitrateInBits(value: string): number {
	const mbps = Number.parseFloat(value);
	return Number.isFinite(mbps) && mbps > 0 ? Math.round(mbps * 1e6) : 30_000_000;
}

/**
 * Construit le `TunerHostInfo` envoyé à `POST /LiveTv/TunerHosts`
 * (`submitForm` de la référence). NextPVR est déclaré comme variante M3U via
 * `Source`, le serveur n'acceptant que `Type: 'm3u'`.
 */
export function tunerInfoFromForm(form: TunerForm): TunerHostInfo {
	const info: TunerHostInfo = {
		Type: form.type,
		Url: optionalText(form.url),
		UserAgent: optionalText(form.userAgent),
		FriendlyName: optionalText(form.friendlyName),
		DeviceId: optionalText(form.deviceId),
		TunerCount: positiveInteger(form.tunerCount, 0),
		FallbackMaxStreamingBitrate: bitrateInBits(form.fallbackMaxStreamingBitrate),
		ImportFavoritesOnly: form.importFavoritesOnly,
		AllowHWTranscoding: form.allowHWTranscoding,
		AllowFmp4TranscodingContainer: form.allowFmp4TranscodingContainer,
		AllowStreamSharing: form.allowStreamSharing,
		EnableStreamLooping: form.enableStreamLooping,
		IgnoreDts: form.ignoreDts,
		ReadAtNativeFramerate: form.readAtNativeFramerate
	};

	if (isM3uVariant(info.Type)) {
		info.Source = info.Type;
		info.Type = 'm3u';
	}

	return info;
}

/* ----------------------------------------------------- fournisseurs de guide */

/** Libellé du fournisseur (`getProviderName` de la référence). */
export function providerTypeName(type: string | null | undefined): string {
	switch (type?.toLowerCase()) {
		case 'schedulesdirect':
			return 'Schedules Direct';
		case 'xmltv':
			return 'XMLTV';
		default:
			return 'Unknown';
	}
}

/**
 * Titre de l'écran d'édition du fournisseur, repris du gabarit de la référence
 * (`src/components/tvproviders/{xmltv,schedulesdirect}.template.html`) :
 *
 * - XMLTV : `<h1 class="sectionTitle">Xml TV</h1>` — libellé **fixe**, ni le
 *   `Type` du fournisseur ni son `FriendlyName` ; la casse est celle du gabarit.
 * - Schedules Direct : `<h1>Schedules Direct</h1>`.
 *
 * C'est volontairement distinct de `providerTypeName` : la liste d'administration
 * affiche « XMLTV » (`getProviderName`), l'écran d'édition « Xml TV ».
 */
export function guideFormTitle(type: string | null | undefined): string {
	switch (type?.toLowerCase()) {
		case 'schedulesdirect':
			return 'Schedules Direct';
		case 'xmltv':
			return 'Xml TV';
		default:
			return 'Unknown';
	}
}

/**
 * Lien hash de configuration du fournisseur (`getProviderConfigurationUrl`),
 * `null` pour un type que la référence ne sait pas éditer.
 */
export function providerConfigurationHref(
	type: string | null | undefined,
	id?: string | null
): string | null {
	const normalized = type?.toLowerCase();
	if (normalized !== 'xmltv' && normalized !== 'schedulesdirect') return null;

	const query = new URLSearchParams({ type: normalized });
	if (id) query.set('id', id);

	return `#/dashboard/livetv/guide?${query.toString()}`;
}

/** Sous-titre d'un fournisseur : chemin XMLTV ou identifiant de programmation. */
export function providerSecondary(provider: ListingsProviderInfo): string {
	return provider.Path ?? provider.ListingsId ?? '';
}

/** Catégories XMLTV séparées par `|` (le vide est ignoré). */
export function splitCategories(value: string): string[] {
	return value
		.split('|')
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

/** Recolle les catégories XMLTV pour le champ de saisie. */
export function joinCategories(values: readonly string[] | null | undefined): string {
	return values?.join('|') ?? '';
}

export interface ScheduleCountryOption {
	readonly name: string;
	readonly value: string;
}

/** Aplatit les régions Schedules Direct et trie par nom (`setCountry`). */
export function sortScheduleCountries(
	countries: SchedulesDirectCountries
): ScheduleCountryOption[] {
	const options: ScheduleCountryOption[] = [];

	for (const [region, entries] of Object.entries(countries)) {
		if (region === 'ZZZ' || entries.length === 0) continue;
		for (const entry of entries) {
			options.push({ name: entry.fullName, value: entry.shortName });
		}
	}

	return options.sort((left, right) => left.name.localeCompare(right.name));
}

/* ------------------------------------------------------- réglages DVR */

/** Jours de guide proposés par la référence (`''` = automatique). */
export const DVR_GUIDE_DAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

/** État du formulaire DVR (durées en minutes, comme la référence). */
export interface DvrSettings {
	guideDays: string;
	recordingPath: string;
	movieRecordingPath: string;
	seriesRecordingPath: string;
	prePaddingMinutes: string;
	postPaddingMinutes: string;
	postProcessor: string;
	postProcessorArguments: string;
	saveRecordingNFO: boolean;
	saveRecordingImages: boolean;
}

export function readDvrSettings(config: LiveTvOptions): DvrSettings {
	return {
		guideDays: config.GuideDays ? String(config.GuideDays) : '',
		recordingPath: config.RecordingPath ?? '',
		movieRecordingPath: config.MovieRecordingPath ?? '',
		seriesRecordingPath: config.SeriesRecordingPath ?? '',
		prePaddingMinutes: config.PrePaddingSeconds ? String(config.PrePaddingSeconds / 60) : '',
		postPaddingMinutes: config.PostPaddingSeconds ? String(config.PostPaddingSeconds / 60) : '',
		postProcessor: config.RecordingPostProcessor ?? '',
		postProcessorArguments: config.RecordingPostProcessorArguments ?? '',
		saveRecordingNFO: config.SaveRecordingNFO ?? false,
		saveRecordingImages: config.SaveRecordingImages ?? false
	};
}

function minutesToSeconds(value: string): number {
	const minutes = Number.parseFloat(value);
	return Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes * 60) : 0;
}

/**
 * Applique le formulaire à la configuration chargée. Les options que l'écran
 * n'expose pas (tuners, fournisseurs, sous-dossiers…) sont conservées telles
 * quelles : la référence reconstruisait l'objet complet et pouvait les perdre.
 */
export function applyDvrSettings(
	config: LiveTvOptions,
	settings: DvrSettings
): LiveTvOptions {
	return {
		...config,
		GuideDays: settings.guideDays ? Number.parseInt(settings.guideDays, 10) : null,
		RecordingPath: optionalText(settings.recordingPath),
		MovieRecordingPath: optionalText(settings.movieRecordingPath),
		SeriesRecordingPath: optionalText(settings.seriesRecordingPath),
		PrePaddingSeconds: minutesToSeconds(settings.prePaddingMinutes),
		PostPaddingSeconds: minutesToSeconds(settings.postPaddingMinutes),
		RecordingPostProcessor: optionalText(settings.postProcessor),
		RecordingPostProcessorArguments: optionalText(settings.postProcessorArguments),
		SaveRecordingNFO: settings.saveRecordingNFO,
		SaveRecordingImages: settings.saveRecordingImages
	};
}

/* --------------------------------------------------------- tâche du guide */

/** Tâche `RefreshGuide` de la liste (`tasks.find(...)` de la référence). */
export function findRefreshGuideTask(tasks: readonly TaskInfo[]): TaskInfo | undefined {
	return tasks.find((task) => task.Key === 'RefreshGuide');
}
