/**
 * Modèle des écrans plugins (#60).
 *
 * La référence (`jellyfin-web@6d967b1`, `features/plugins/api/usePluginDetails`)
 * fusionne deux sources : les plugins installés (`GET /Plugins`) et le catalogue
 * des dépôts (`GET /Packages`). Un plugin installé mais absent du catalogue
 * (serveur sans réseau) doit rester listé : la fusion tolère donc des versions
 * vides et n'échoue jamais sur une source manquante.
 */
import {
	PluginStatus,
	type ConfigurationPageInfo,
	type PackageInfo,
	type PluginInfo,
	type VersionInfo
} from '#lib/api/index.js';

export type PluginStatusOption = 'all' | 'available' | 'installed';

export interface PluginEntry {
	readonly id: string;
	readonly name: string;
	readonly description?: string;
	readonly owner?: string;
	readonly category?: string;
	readonly status?: PluginStatus;
	readonly isInstalled: boolean;
	readonly isEnabled: boolean;
	readonly canUninstall: boolean;
	readonly hasImage: boolean;
	/** Image fournie par le catalogue des dépôts (repli sans image locale). */
	readonly imageUrl?: string;
	readonly installedVersion?: string;
	/** Version affichée : installée si connue, sinon la dernière du dépôt. */
	readonly version?: VersionInfo;
	readonly versions: readonly VersionInfo[];
	readonly latestVersion?: VersionInfo;
	readonly updateAvailable: boolean;
	readonly configurationPageName?: string;
}

/**
 * Catégories des dépôts → clés des catalogues Jellyfin, comme
 * `constants/categoryLabels.ts` de la référence.
 */
const CATEGORY_LABEL_KEYS: Readonly<Record<string, string>> = {
	administration: 'HeaderAdmin',
	general: 'General',
	anime: 'Anime',
	books: 'Books',
	livetv: 'LiveTV',
	moviesandshows: 'MoviesAndShows',
	music: 'TabMusic',
	subtitles: 'Subtitles',
	other: 'Other'
};

const STATUS_KEYS: Readonly<Record<string, string>> = {
	Active: 'App.PluginStatusActive',
	Restart: 'App.PluginStatusRestart',
	Deleted: 'App.PluginStatusDeleted',
	Superseded: 'App.PluginStatusSuperseded',
	Superceded: 'App.PluginStatusSuperseded',
	Malfunctioned: 'App.PluginStatusMalfunctioned',
	NotSupported: 'App.PluginStatusNotSupported',
	Disabled: 'App.PluginStatusDisabled'
};

/** Catégories de premier niveau (référence `MAIN_CATEGORIES`). */
const MAIN_CATEGORIES = new Set([
	'administration',
	'general',
	'anime',
	'books',
	'livetv',
	'moviesandshows',
	'music',
	'subtitles'
]);

/** Catégories historiques sans fiche de dépôt (mêmes exceptions que la référence). */
const BUILTIN_CATEGORIES: Readonly<Record<string, string>> = {
	a629c0dafac54c7e931a7174223f14c8: 'Music', // AudioDB
	'8c95c4d2e50c4fb0a4f36c06ff0f9a1a': 'Music', // MusicBrainz
	a628c0dafac54c7e9d1a7134223f14c8: 'MoviesAndShows', // OMDb
	b8715ed16c4745289ad3f72deb539cd4: 'MoviesAndShows', // TMDb
	'872a78491171458da6fb3de3d442ad30': 'General' // Studio Images
};

export function pluginStatusKey(status: PluginStatus | undefined): string {
	return (status && STATUS_KEYS[status]) || 'LabelNotInstalled';
}

export function pluginCategoryLabelKey(category: string | undefined): string {
	return (category && CATEGORY_LABEL_KEYS[category.toLowerCase()]) || 'Other';
}

/**
 * Compare deux versions Jellyfin (`1.10` > `1.9`). Les suffixes (`-beta`)
 * sont ignorés : seule la partie numérique de chaque segment compte.
 */
export function compareVersions(left: string, right: string): number {
	const leftParts = left.split('.');
	const rightParts = right.split('.');
	const length = Math.max(leftParts.length, rightParts.length);

	for (let index = 0; index < length; index += 1) {
		const leftValue = Number.parseInt(leftParts[index] ?? '0', 10) || 0;
		const rightValue = Number.parseInt(rightParts[index] ?? '0', 10) || 0;
		if (leftValue !== rightValue) return leftValue > rightValue ? 1 : -1;
	}

	return 0;
}

/** HACK documenté de la référence : le serveur peut renvoyer plusieurs entrées. */
function findBestPluginInfo(id: string, plugins: readonly PluginInfo[]): PluginInfo | undefined {
	const matches = plugins.filter((plugin) => plugin.Id === id);
	if (matches.length === 0) return undefined;
	if (matches.length === 1) return matches[0];

	return (
		matches.find((plugin) => plugin.Status === PluginStatus.Disabled) ??
		matches.find((plugin) => plugin.Status === PluginStatus.Restart) ??
		matches[0]
	);
}

/**
 * Choisit la page de configuration d'un plugin : la page marquée pour le menu
 * principal en priorité, sinon la première (référence `configurationPage.ts`).
 */
export function findBestConfigurationPage(
	pages: readonly ConfigurationPageInfo[],
	pluginId: string
): ConfigurationPageInfo | undefined {
	const candidates = pages.filter((page) => page.PluginId === pluginId);
	if (candidates.length <= 1) return candidates[0];

	return candidates.find((page) => page.EnableInMainMenu) ?? candidates[0];
}

function pluginIds(plugins: readonly PluginInfo[], packages: readonly PackageInfo[]): string[] {
	const ids = new Set<string>();
	for (const plugin of plugins) if (plugin.Id) ids.add(plugin.Id);
	for (const pkg of packages) if (pkg.guid) ids.add(pkg.guid);
	return [...ids];
}

/** Fusionne installés et catalogue en une entrée par identifiant, triée par nom. */
export function mergePluginEntries(
	plugins: readonly PluginInfo[],
	packages: readonly PackageInfo[],
	configurationPages: readonly ConfigurationPageInfo[] = []
): PluginEntry[] {
	return pluginIds(plugins, packages)
		.map((id): PluginEntry => {
			const info = findBestPluginInfo(id, plugins);
			const pkg = packages.find((entry) => entry.guid === id);
			const latestVersion = pkg?.versions?.[0];
			const installedVersion = info?.Version;
			const version = info
				? (pkg?.versions?.find((candidate) => candidate.version === info.Version) ?? {
						version: info.Version,
						VersionNumber: info.Version
					})
				: latestVersion;

			return {
				id,
				name: info?.Name || pkg?.name || id,
				description: info?.Description || pkg?.description || pkg?.overview,
				owner: info?.CanUninstall === false ? 'jellyfin' : pkg?.owner,
				category: pkg?.category ?? BUILTIN_CATEGORIES[id],
				status: info?.Status,
				isInstalled: info !== undefined,
				isEnabled: info?.Status !== PluginStatus.Disabled,
				canUninstall: Boolean(info?.CanUninstall),
				hasImage: Boolean(info?.HasImage),
				imageUrl: pkg?.imageUrl ?? undefined,
				installedVersion,
				version,
				versions: pkg?.versions ?? [],
				latestVersion,
				updateAvailable:
					Boolean(info) &&
					Boolean(latestVersion?.version) &&
					Boolean(installedVersion) &&
					compareVersions(latestVersion?.version ?? '', installedVersion ?? '') > 0,
				configurationPageName: findBestConfigurationPage(configurationPages, id)?.Name
			};
		})
		.sort((left, right) => left.name.localeCompare(right.name));
}

export interface PluginFilter {
	readonly status: PluginStatusOption;
	readonly category?: string | null;
	readonly query?: string | null;
}

/** Filtre de la liste : statut (installé / catalogue), catégorie puis recherche. */
export function filterPluginEntries(
	entries: readonly PluginEntry[],
	{ status, category, query }: PluginFilter
): PluginEntry[] {
	const term = query?.trim().toLowerCase() ?? '';
	const wantedCategory = category?.toLowerCase() ?? '';

	return entries.filter((entry) => {
		if (status === 'installed' && !entry.isInstalled) return false;
		if (status === 'available' && entry.isInstalled) return false;

		if (wantedCategory) {
			if (wantedCategory === 'other') {
				// La référence range dans « Autre » toute catégorie absente de la
				// liste principale (`MAIN_CATEGORIES`), y compris vide ou inconnue.
				if (!entry.category || MAIN_CATEGORIES.has(entry.category.toLowerCase())) {
					return false;
				}
			} else if (entry.category?.toLowerCase() !== wantedCategory) {
				return false;
			}
		}

		return term.length === 0 || entry.name.toLowerCase().includes(term);
	});
}

export function findPluginEntry(
	entries: readonly PluginEntry[],
	id: string
): PluginEntry | undefined {
	return entries.find((entry) => entry.id === id);
}

/**
 * Image d'un plugin, même repli que la référence (`plugin.tsx`, lignes 106-115) :
 * image servie par le serveur pour un plugin installé qui en déclare une, sinon
 * `imageUrl` du catalogue, sinon aucune image (icône de repli côté écran).
 *
 * L'URL passe par la base du client API (`JellyfinApiClient.baseUrl`), jamais
 * par `/web` : le serveur la sert à la racine (`/Plugins/{id}/{version}/Image`).
 */
export function pluginImageUrl(
	entry: PluginEntry,
	baseUrl: string | null | undefined
): string | undefined {
	if (entry.isInstalled && entry.hasImage && entry.installedVersion && baseUrl) {
		const root = baseUrl.replace(/\/+$/, '');
		return `${root}/Plugins/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.installedVersion)}/Image`;
	}

	return entry.imageUrl;
}

/** Dépôt : URL http(s) absolue, seule forme acceptée par le serveur. */
export function isValidRepositoryUrl(value: string): boolean {
	if (!value.trim()) return false;

	try {
		const url = new URL(value);
		return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
	} catch {
		return false;
	}
}

const DEFAULT_WEB_BASE = '/web/';
const ABSOLUTE_ORIGIN = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * URL exacte de la page de configuration servie par le serveur, jamais
 * réimplémentée : `/web/configurationpage?name=…` (contrat du drop-in QA).
 * La base par défaut est celle du document (`…/web/` en production) ; elle est
 * rendue absolue quand le document l'est, pour que l'iframe ait une URL exacte.
 */
export function configurationPageUrl(name: string, base?: string): string {
	const raw = base ?? (typeof document === 'undefined' ? '' : document.baseURI);
	const usable = raw && raw !== 'about:blank' ? raw : DEFAULT_WEB_BASE;
	const absolute = ABSOLUTE_ORIGIN.test(usable);
	const resolved = absolute
		? new URL('configurationpage', usable)
		: new URL(
				'configurationpage',
				`http://localhost${usable.startsWith('/') ? usable : DEFAULT_WEB_BASE}`
			);

	if (name) resolved.searchParams.set('name', name);

	return absolute ? resolved.href : `${resolved.pathname}${resolved.search}`;
}
