// Navigation du dashboard admin.
//
// Reprend les sections du tiroir de `jellyfin-web@6d967b1`
// (`src/apps/dashboard/components/drawer/sections/**`) : Serveur, Appareils,
// TV en direct, Extensions, Avancé. Les libellés sont des clés des catalogues
// Jellyfin ; tout ce qui n'existe pas dans la référence est préfixé `App.Admin`.
//
// Les routes filles du dashboard sont toutes enregistrées sur la même page
// conteneur (`DashboardPage`) tant qu'elles ne sont pas livrées : la navigation,
// le titre et le fil d'Ariane viennent de cette table, jamais des pages.

import type { Resolution } from '#lib/router/match.js';

export type DashboardRouteId =
	| 'dashboard'
	| 'dashboard-activity'
	| 'dashboard-backups'
	| 'dashboard-branding'
	| 'dashboard-devices'
	| 'dashboard-settings'
	| 'dashboard-keys'
	| 'dashboard-libraries'
	| 'dashboard-libraries-display'
	| 'dashboard-libraries-metadata'
	| 'dashboard-libraries-nfo'
	| 'dashboard-livetv'
	| 'dashboard-livetv-recordings'
	| 'dashboard-logs'
	| 'dashboard-logs-file'
	| 'dashboard-networking'
	| 'dashboard-playback-resume'
	| 'dashboard-playback-streaming'
	| 'dashboard-playback-transcoding'
	| 'dashboard-playback-trickplay'
	| 'dashboard-plugins'
	| 'dashboard-plugins-plugin'
	| 'dashboard-plugins-repositories'
	| 'dashboard-tasks'
	| 'dashboard-tasks-task'
	| 'dashboard-users'
	| 'dashboard-users-add'
	| 'dashboard-users-tab'
	| 'dashboard-livetv-guide'
	| 'dashboard-livetv-tuner';

export interface DashboardNavLink {
	readonly id: string;
	readonly labelKey: string;
	readonly href: string;
	readonly path: string;
	/** Vrai pour activer l'entrée sur ses sous-chemins (`users/…`, `logs/…`). */
	readonly prefix?: boolean;
	/** Sous-chemins qui ne doivent pas activer cette entrée malgré `prefix`. */
	readonly excludePaths?: readonly string[];
}

export interface DashboardNavGroup {
	readonly id: string;
	readonly labelKey: string;
	readonly href: string;
	readonly path: string;
	readonly children: readonly DashboardNavLink[];
}

export type DashboardNavEntry = DashboardNavLink | DashboardNavGroup;

export interface DashboardNavSection {
	readonly id: string;
	readonly labelKey: string;
	readonly entries: readonly DashboardNavEntry[];
}

export type DashboardTabGroupId = 'libraries' | 'playback' | 'livetv' | 'plugins';

export interface DashboardRouteMeta {
	readonly labelKey: string;
	/** Parent du fil d'Ariane (absent pour une page de premier niveau). */
	readonly parent?: { readonly labelKey: string; readonly href: string };
	/** Groupe de la sous-navigation par onglets. */
	readonly tabs?: DashboardTabGroupId;
}

export interface DashboardBreadcrumb {
	readonly labelKey: string;
	readonly href?: string;
}

function link(
	id: string,
	labelKey: string,
	path: string,
	options: { prefix?: boolean; excludePaths?: readonly string[] } = {}
): DashboardNavLink {
	return { id, labelKey, href: `#/${path}`, path, ...options };
}

export const DASHBOARD_NAV_SECTIONS: readonly DashboardNavSection[] = [
	{
		id: 'server',
		labelKey: 'TabServer',
		entries: [
			link('dashboard', 'TabDashboard', 'dashboard'),
			link('settings', 'General', 'dashboard/settings'),
			link('branding', 'HeaderBranding', 'dashboard/branding'),
			link('users', 'HeaderUsers', 'dashboard/users', { prefix: true }),
			{
				id: 'libraries',
				labelKey: 'HeaderLibraries',
				href: '#/dashboard/libraries',
				path: 'dashboard/libraries',
				children: [
					link('libraries-root', 'HeaderLibraries', 'dashboard/libraries'),
					link('libraries-display', 'Display', 'dashboard/libraries/display'),
					link('libraries-metadata', 'LabelMetadata', 'dashboard/libraries/metadata'),
					link('libraries-nfo', 'TabNfoSettings', 'dashboard/libraries/nfo')
				]
			},
			{
				id: 'playback',
				labelKey: 'TitlePlayback',
				href: '#/dashboard/playback/transcoding',
				path: 'dashboard/playback',
				children: [
					link('playback-transcoding', 'Transcoding', 'dashboard/playback/transcoding'),
					link('playback-resume', 'ButtonResume', 'dashboard/playback/resume'),
					link('playback-streaming', 'TabStreaming', 'dashboard/playback/streaming'),
					link('playback-trickplay', 'Trickplay', 'dashboard/playback/trickplay')
				]
			}
		]
	},
	{
		id: 'devices',
		labelKey: 'HeaderDevices',
		entries: [
			link('devices', 'HeaderDevices', 'dashboard/devices'),
			link('activity', 'HeaderActivity', 'dashboard/activity')
		]
	},
	{
		id: 'livetv',
		labelKey: 'LiveTV',
		entries: [
			link('livetv', 'LiveTV', 'dashboard/livetv'),
			link('livetv-recordings', 'HeaderDVR', 'dashboard/livetv/recordings'),
			link('livetv-guide', 'Guide', 'dashboard/livetv/guide'),
			link('livetv-tuner', 'App.AdminTuner', 'dashboard/livetv/tuner')
		]
	},
	{
		id: 'plugins',
		labelKey: 'TabPlugins',
		entries: [
			link('plugins', 'TabPlugins', 'dashboard/plugins', {
				prefix: true,
				excludePaths: ['dashboard/plugins/repositories']
			}),
			link('plugins-repositories', 'App.AdminPluginRepositories', 'dashboard/plugins/repositories')
		]
	},
	{
		id: 'advanced',
		labelKey: 'TabAdvanced',
		entries: [
			link('networking', 'TabNetworking', 'dashboard/networking'),
			link('keys', 'HeaderApiKeys', 'dashboard/keys'),
			link('backups', 'HeaderBackups', 'dashboard/backups'),
			link('logs', 'TabLogs', 'dashboard/logs', { prefix: true }),
			link('tasks', 'TabScheduledTasks', 'dashboard/tasks', { prefix: true })
		]
	}
];

const TAB_GROUP_LINKS: Readonly<Record<DashboardTabGroupId, readonly DashboardNavLink[]>> = {
	libraries: [
		link('tabs-libraries', 'HeaderLibraries', 'dashboard/libraries'),
		link('tabs-libraries-display', 'Display', 'dashboard/libraries/display'),
		link('tabs-libraries-metadata', 'LabelMetadata', 'dashboard/libraries/metadata'),
		link('tabs-libraries-nfo', 'TabNfoSettings', 'dashboard/libraries/nfo')
	],
	playback: [
		link('tabs-playback-transcoding', 'Transcoding', 'dashboard/playback/transcoding'),
		link('tabs-playback-resume', 'ButtonResume', 'dashboard/playback/resume'),
		link('tabs-playback-streaming', 'TabStreaming', 'dashboard/playback/streaming'),
		link('tabs-playback-trickplay', 'Trickplay', 'dashboard/playback/trickplay')
	],
	livetv: [
		link('tabs-livetv', 'LiveTV', 'dashboard/livetv'),
		link('tabs-livetv-recordings', 'HeaderDVR', 'dashboard/livetv/recordings'),
		link('tabs-livetv-guide', 'Guide', 'dashboard/livetv/guide'),
		link('tabs-livetv-tuner', 'App.AdminTuner', 'dashboard/livetv/tuner')
	],
	plugins: [
		link('tabs-plugins', 'TabPlugins', 'dashboard/plugins'),
		link('tabs-plugins-repositories', 'App.AdminPluginRepositories', 'dashboard/plugins/repositories')
	]
};

const LIBRARIES_PARENT = { labelKey: 'HeaderLibraries', href: '#/dashboard/libraries' };
const PLAYBACK_PARENT = { labelKey: 'TitlePlayback', href: '#/dashboard/playback/transcoding' };
const LIVETV_PARENT = { labelKey: 'LiveTV', href: '#/dashboard/livetv' };
const PLUGINS_PARENT = { labelKey: 'TabPlugins', href: '#/dashboard/plugins' };
const USERS_PARENT = { labelKey: 'HeaderUsers', href: '#/dashboard/users' };
const LOGS_PARENT = { labelKey: 'TabLogs', href: '#/dashboard/logs' };
const TASKS_PARENT = { labelKey: 'TabScheduledTasks', href: '#/dashboard/tasks' };

export const DASHBOARD_ROUTE_META: Readonly<Record<DashboardRouteId, DashboardRouteMeta>> = {
	dashboard: { labelKey: 'TabDashboard' },
	'dashboard-activity': { labelKey: 'HeaderActivity' },
	'dashboard-backups': { labelKey: 'HeaderBackups' },
	'dashboard-branding': { labelKey: 'HeaderBranding' },
	'dashboard-devices': { labelKey: 'HeaderDevices' },
	'dashboard-settings': { labelKey: 'General' },
	'dashboard-keys': { labelKey: 'HeaderApiKeys' },
	'dashboard-libraries': { labelKey: 'HeaderLibraries', tabs: 'libraries' },
	'dashboard-libraries-display': {
		labelKey: 'Display',
		parent: LIBRARIES_PARENT,
		tabs: 'libraries'
	},
	'dashboard-libraries-metadata': {
		labelKey: 'LabelMetadata',
		parent: LIBRARIES_PARENT,
		tabs: 'libraries'
	},
	'dashboard-libraries-nfo': {
		labelKey: 'TabNfoSettings',
		parent: LIBRARIES_PARENT,
		tabs: 'libraries'
	},
	'dashboard-livetv': { labelKey: 'LiveTV', tabs: 'livetv' },
	'dashboard-livetv-recordings': {
		labelKey: 'HeaderDVR',
		parent: LIVETV_PARENT,
		tabs: 'livetv'
	},
	'dashboard-logs': { labelKey: 'TabLogs' },
	'dashboard-logs-file': { labelKey: 'App.AdminLogFile', parent: LOGS_PARENT },
	'dashboard-networking': { labelKey: 'TabNetworking' },
	'dashboard-playback-resume': {
		labelKey: 'ButtonResume',
		parent: PLAYBACK_PARENT,
		tabs: 'playback'
	},
	'dashboard-playback-streaming': {
		labelKey: 'TabStreaming',
		parent: PLAYBACK_PARENT,
		tabs: 'playback'
	},
	'dashboard-playback-transcoding': { labelKey: 'Transcoding', tabs: 'playback' },
	'dashboard-playback-trickplay': {
		labelKey: 'Trickplay',
		parent: PLAYBACK_PARENT,
		tabs: 'playback'
	},
	'dashboard-plugins': { labelKey: 'TabPlugins', tabs: 'plugins' },
	'dashboard-plugins-plugin': {
		labelKey: 'App.AdminPlugin',
		parent: PLUGINS_PARENT,
		tabs: 'plugins'
	},
	'dashboard-plugins-repositories': {
		labelKey: 'App.AdminPluginRepositories',
		parent: PLUGINS_PARENT,
		tabs: 'plugins'
	},
	'dashboard-tasks': { labelKey: 'TabScheduledTasks' },
	'dashboard-tasks-task': {
		labelKey: 'App.AdminScheduledTask',
		parent: TASKS_PARENT
	},
	'dashboard-users': { labelKey: 'HeaderUsers' },
	'dashboard-users-add': { labelKey: 'App.AdminAddUser', parent: USERS_PARENT },
	'dashboard-users-tab': { labelKey: 'App.AdminUser', parent: USERS_PARENT },
	'dashboard-livetv-guide': {
		labelKey: 'Guide',
		parent: LIVETV_PARENT,
		tabs: 'livetv'
	},
	'dashboard-livetv-tuner': {
		labelKey: 'App.AdminTuner',
		parent: LIVETV_PARENT,
		tabs: 'livetv'
	}
};

export const DASHBOARD_ROUTE_IDS = Object.freeze(
	Object.keys(DASHBOARD_ROUTE_META)
) as readonly DashboardRouteId[];

/** Chemin du routeur (sans `#/`) sous le dashboard, y compris la racine. */
export function isDashboardPath(path: string): boolean {
	return path === 'dashboard' || path.startsWith('dashboard/');
}

export function isNavigationGroup(entry: DashboardNavEntry): entry is DashboardNavGroup {
	return 'children' in entry;
}

export function isDashboardNavLinkActive(link: DashboardNavLink, path: string): boolean {
	const exact = path === link.path;
	const within = link.prefix === true && path.startsWith(`${link.path}/`);
	if (!exact && !within) return false;

	if (link.excludePaths?.some((excluded) => path === excluded || path.startsWith(`${excluded}/`))) {
		return false;
	}

	return true;
}

export function isDashboardNavGroupActive(group: DashboardNavGroup, path: string): boolean {
	if (path === group.path || path.startsWith(`${group.path}/`)) return true;
	return group.children.some((child) => isDashboardNavLinkActive(child, path));
}

export function dashboardRouteMeta(id: string): DashboardRouteMeta | null {
	return Object.hasOwn(DASHBOARD_ROUTE_META, id)
		? DASHBOARD_ROUTE_META[id as DashboardRouteId]
		: null;
}

export function dashboardTitleKey(resolution: Resolution): string {
	if (resolution.kind !== 'route') return 'TabDashboard';
	return dashboardRouteMeta(resolution.route.id)?.labelKey ?? 'TabDashboard';
}

/** Fil d'Ariane : Tableau de bord, parent de section, page courante (sans lien). */
export function dashboardBreadcrumb(resolution: Resolution): readonly DashboardBreadcrumb[] {
	if (resolution.kind !== 'route') return [];

	const meta = dashboardRouteMeta(resolution.route.id);
	if (!meta) return [];

	if (resolution.route.id === 'dashboard') return [{ labelKey: 'TabDashboard' }];

	const crumbs: DashboardBreadcrumb[] = [{ labelKey: 'TabDashboard', href: '#/dashboard' }];
	if (meta.parent) crumbs.push(meta.parent);
	crumbs.push({ labelKey: meta.labelKey });

	return crumbs;
}

/** Onglets de la sous-navigation pour la page courante (vide hors groupe). */
export function dashboardTabs(resolution: Resolution): readonly DashboardNavLink[] {
	if (resolution.kind !== 'route') return [];

	const tabs = dashboardRouteMeta(resolution.route.id)?.tabs;
	return tabs ? TAB_GROUP_LINKS[tabs] : [];
}
