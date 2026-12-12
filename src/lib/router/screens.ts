// Registre des écrans du routeur (issue 124).
//
// Ajouter un écran = ajouter une entrée ici (chargement dynamique + props dérivées de
// la résolution), puis retirer l'identifiant de `SCREEN_PLACEHOLDERS`. `Router.svelte`
// n'est plus modifié : deux écrans peuvent être livrés en parallèle sans conflit.
//
// Les routes pas encore livrées sont déclarées explicitement dans `SCREEN_PLACEHOLDERS` :
// le routeur rend alors `RoutePlaceholder`. `scripts/generate-routes.mjs --check` échoue
// si une route du manifeste n'est ni enregistrée ni déclarée en placeholder.
//
// Les routes auxiliaires restent hors du registre tant qu'elles ne sont pas livrées :
// `configurationpage` rend `RoutePlaceholder` (c'est une page servie par le serveur).
// Exception : l'index `dashboard` (#54) et l'éditeur `metadata` (#59) sont enregistrés
// car ce sont de vraies pages ; le générateur accepte un identifiant auxiliaire dans
// le registre sans l'exiger.
import type { Component } from 'svelte';

import { prefetchDetailsItem } from '#lib/details/prefetch.js';
import type { MediaGridRouteId } from '#lib/media-grid/routes.js';

import type { MatchedResolution } from './match.js';
import type { RouteId, ScreenRouteId } from './routes.js';

/**
 * Module Svelte chargé à la demande : la forme d'un `import()` de composant.
 *
 * `Component<never>` est le type commun d'une table hétérogène : chaque composant du
 * registre accepte ses propres props, et le routeur construit l'objet props à
 * l'exécution (`props()` ci-dessous). Le rendu passe par `renderScreen`.
 */
export interface ScreenModule {
	readonly default: Component<never>;
}

export interface ScreenContext {
	readonly resolution: MatchedResolution;
}

export interface ScreenEntry {
	/** `import()` dynamique : l'écran reste dans son propre chunk, hors bundle initial. */
	readonly load: () => Promise<ScreenModule>;
	/** Props de l'écran, dérivées de la résolution ; aucune par défaut. */
	readonly props?: (context: ScreenContext) => Record<string, unknown>;
	/**
	 * Requêtes de données lancées au match de la route, en parallèle du
	 * téléchargement du chunk : les écrans les consomment ensuite (voir
	 * `details/prefetch.ts`). Jamais attendu, jamais bloquant.
	 */
	readonly prefetch?: (context: ScreenContext) => void;
}

/**
 * Vue rendue d'un composant du registre : les props sont hétérogènes par nature, donc
 * leur vérification se fait dans l'entrée du registre, pas au point de rendu.
 */
export function renderScreen(module: ScreenModule): Component<Record<string, unknown>> {
	return module.default as unknown as Component<Record<string, unknown>>;
}

/** Onglet de `#/livetv` : index de la référence ou nom interne. */
function livetvTab(
	value: string | null
):
	| 'programs'
	| 'guide'
	| 'channels'
	| 'recordings'
	| 'schedule'
	| 'series' {
	switch (value) {
		case '1':
		case 'guide':
			return 'guide';
		case '2':
		case 'channels':
			return 'channels';
		case '3':
		case 'recordings':
			return 'recordings';
		case '4':
		case 'schedule':
			return 'schedule';
		case '5':
		case 'series':
			return 'series';
		default:
			return 'programs';
	}
}

const dashboardHome: ScreenEntry = {
	load: () => import('#lib/dashboard/home/HomePage.svelte'),
	props: ({ resolution }) => ({ resolution })
};

/*
 * Écrans plugins (#60) : la liste (installés + catalogue), le détail, les
 * dépôts et la page de configuration servie par le serveur (iframe).
 */
const pluginsList: ScreenEntry = {
	load: () => import('#lib/dashboard/plugins/PluginsPage.svelte'),
	props: ({ resolution }) => ({ resolution })
};

const pluginsDetail: ScreenEntry = {
	load: () => import('#lib/dashboard/plugins/PluginDetailPage.svelte'),
	props: ({ resolution }) => ({ resolution })
};

const pluginsRepositories: ScreenEntry = {
	load: () => import('#lib/dashboard/plugins/PluginRepositoriesPage.svelte'),
	props: ({ resolution }) => ({ resolution })
};

const pluginConfigurationPage: ScreenEntry = {
	load: () => import('#lib/dashboard/plugins/PluginConfigurationPage.svelte'),
	props: ({ resolution }) => ({ resolution })
};

/*
 * Écrans livrés. Chaque entrée est vérifiée par `satisfies` : une faute de frappe dans
 * un identifiant de route casse le typecheck, et le générateur signale les routes
 * orphelines (celles qui ne sont ni ici ni dans `SCREEN_PLACEHOLDERS`).
 */
export const SCREEN_REGISTRY = {
	login: {
		load: () => import('#lib/login/LoginPage.svelte'),
		props: ({ resolution }) => ({ query: Object.fromEntries(resolution.rawQuery.entries()) })
	},
	// Récupération de mot de passe (public) : deux écrans de la référence,
	// `POST /Users/ForgotPassword` puis `/Users/ForgotPassword/Pin`.
	forgotpassword: { load: () => import('#lib/forgot-password/ForgotPasswordPage.svelte') },
	forgotpasswordpin: { load: () => import('#lib/forgot-password/ForgotPasswordPinPage.svelte') },
	addserver: { load: () => import('#lib/servers/AddServerPage.svelte') },
	selectserver: { load: () => import('#lib/servers/SelectServerPage.svelte') },
	quickconnect: {
		load: () => import('#lib/quickconnect/QuickConnectPage.svelte'),
		props: ({ resolution }) => ({ query: Object.fromEntries(resolution.rawQuery.entries()) })
	},
	home: { load: () => import('#lib/home/HomePage.svelte') },
	homevideos: mediaGrid('homevideos'),
	movies: mediaGrid('movies'),
	music: { load: () => import('#lib/music/MusicPage.svelte') },
	books: mediaGrid('books'),
	musicvideos: mediaGrid('musicvideos'),
	boxsets: mediaGrid('boxsets'),
	playlists: mediaGrid('playlists'),
	mixed: mediaGrid('mixed'),
	livetv: {
		load: () => import('#lib/livetv/LiveTvPage.svelte'),
		props: ({ resolution }) => ({
			// `?tab=` suit la référence (`livetvsuggested.js` : index numérique,
			// 0 = Programmes, 1 = Guide, 2 = Chaînes) ; les noms restent acceptés
			// pour les liens internes. Sans query, 0 (Programmes) comme en amont.
			initialTab: livetvTab(resolution.rawQuery.get('tab'))
		})
	},
	search: {
		load: () => import('#lib/search/SearchPage.svelte'),
		props: ({ resolution }) => ({
			parentId: typeof resolution.query.parentId === 'string' ? resolution.query.parentId : null,
			collectionType:
				typeof resolution.query.collectionType === 'string'
					? resolution.query.collectionType
					: null,
			initialQuery: typeof resolution.query.query === 'string' ? resolution.query.query : ''
		})
	},
	tv: mediaGrid('tv'),
	userprofile: {
		load: () => import('#lib/profile/UserProfilePage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	details: {
		load: () => import('#lib/details/DetailsPage.svelte'),
		prefetch: ({ resolution }) => prefetchDetailsItem(String(resolution.query.id ?? '')),
		props: ({ resolution }) => ({
			itemId: String(resolution.query.id ?? ''),
			// Déclencheur DEV-only du lecteur audio (#38), jamais livré en prod.
			audioDev: import.meta.env.DEV && resolution.rawQuery.get('audio') === '1'
		})
	},
	list: {
		load: () => import('#lib/media-list/ListPage.svelte'),
		props: ({ resolution }) => ({
			parentId: typeof resolution.query.parentId === 'string' ? resolution.query.parentId : null,
			type: typeof resolution.query.type === 'string' ? resolution.query.type : null
		})
	},
	lyrics: {
		load: () => import('#lib/lyrics/LyricsPage.svelte'),
		props: ({ resolution }) => ({
			// `?id=` sert de repli quand aucune piste ne joue ; en lecture, la page
			// suit la file du moteur audio (#38).
			itemId: typeof resolution.query.id === 'string' ? resolution.query.id : null
		})
	},
	video: {
		load: () => import('#lib/playback/VideoPage.svelte'),
		props: ({ resolution }) => ({
			itemId: String(resolution.query.id ?? ''),
			mediaSourceId:
				typeof resolution.query.mediaSourceId === 'string' ? resolution.query.mediaSourceId : null,
			startPositionTicks:
				typeof resolution.query.startPositionTicks === 'number'
					? resolution.query.startPositionTicks
					: 0,
			// Déclencheur minimal du changement de piste (#35), jamais livré en
			// production : l'OSD est #37. Lu dans `rawQuery` (paramètre applicatif,
			// hors schéma de la référence) et gardé par `import.meta.env.DEV`.
			trackControls: import.meta.env.DEV && resolution.rawQuery.get('tracks') === '1'
		})
	},
	'wizard-start': { load: () => import('#lib/wizard/StartPage.svelte') },
	'wizard-user': { load: () => import('#lib/wizard/UserPage.svelte') },
	'wizard-library': { load: () => import('#lib/wizard/LibraryPage.svelte') },
	'wizard-settings': { load: () => import('#lib/wizard/SettingsPage.svelte') },
	'wizard-remoteaccess': { load: () => import('#lib/wizard/RemoteAccessPage.svelte') },
	'wizard-finish': { load: () => import('#lib/wizard/FinishPage.svelte') },
	// Cadre admin (#54) : les routes pas encore livrées partagent la page conteneur.
	// L'index est l'accueil à widgets (issue 155).
	dashboard: dashboardHome,
	'dashboard-activity': {
		load: () => import('#lib/dashboard/activity/ActivityPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-backups': {
		load: () => import('#lib/dashboard/backups/BackupsPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-branding': {
		load: () => import('#lib/dashboard/branding/BrandingPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-devices': {
		load: () => import('#lib/dashboard/devices/DevicesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-settings': {
		load: () => import('#lib/dashboard/settings/SettingsPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-keys': {
		load: () => import('#lib/dashboard/keys/KeysPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-libraries': {
		load: () => import('#lib/dashboard/libraries/LibrariesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-libraries-display': {
		load: () => import('#lib/dashboard/libraries/DisplayPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-libraries-metadata': {
		load: () => import('#lib/dashboard/libraries/MetadataPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-libraries-nfo': {
		load: () => import('#lib/dashboard/libraries/NfoPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-livetv': {
		load: () => import('#lib/dashboard/livetv/LiveTvPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-livetv-recordings': {
		load: () => import('#lib/dashboard/livetv/RecordingsPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-logs': {
		load: () => import('#lib/logs/LogsPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-logs-file': {
		load: () => import('#lib/logs/LogFilePage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-networking': {
		load: () => import('#lib/dashboard/networking/NetworkingPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-playback-resume': {
		load: () => import('#lib/dashboard/playback/ResumePage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-playback-streaming': {
		load: () => import('#lib/dashboard/playback/StreamingPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-playback-transcoding': {
		load: () => import('#lib/dashboard/playback/TranscodingPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-playback-trickplay': {
		load: () => import('#lib/dashboard/playback/TrickplayPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-plugins': pluginsList,
	'dashboard-plugins-plugin': pluginsDetail,
	'dashboard-plugins-repositories': pluginsRepositories,
	'dashboard-tasks': {
		load: () => import('#lib/tasks/TasksPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-tasks-task': {
		load: () => import('#lib/tasks/TaskPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-users': {
		load: () => import('#lib/dashboard/users/UsersPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-users-add': {
		load: () => import('#lib/dashboard/users/UserAddPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-users-tab': {
		load: () => import('#lib/dashboard/users/UserEditPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-livetv-guide': {
		load: () => import('#lib/dashboard/livetv/GuidePage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	'dashboard-livetv-tuner': {
		load: () => import('#lib/dashboard/livetv/TunerPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	// Route auxiliaire servie par le serveur : notre écran ne fait que l'encadrer
	// dans une iframe (jamais de réimplémentation, #60).
	configurationpage: pluginConfigurationPage,
	// Éditeur de métadonnées (#59) : route auxiliaire `#/metadata?id=…`, livrée
	// comme un vrai écran (elle n'est plus un placeholder).
	metadata: {
		load: () => import('#lib/metadata/MetadataEditPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	// Préférences utilisateur (#46) : menu + cinq pages de la référence.
	mypreferencesmenu: {
		load: () => import('#lib/preferences/PreferencesMenuPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	mypreferencesdisplay: {
		load: () => import('#lib/preferences/DisplayPreferencesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	mypreferenceshome: {
		load: () => import('#lib/preferences/HomePreferencesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	mypreferencesplayback: {
		load: () => import('#lib/preferences/PlaybackPreferencesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	mypreferencessubtitles: {
		load: () => import('#lib/preferences/SubtitlePreferencesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	mypreferencescontrols: {
		load: () => import('#lib/preferences/ControlsPreferencesPage.svelte'),
		props: ({ resolution }) => ({ resolution })
	},
	// File de lecture (#47) : page plein écran pilotant la session audio unique.
	queue: { load: () => import('#lib/queue/QueuePage.svelte') }
} as const satisfies Partial<Record<RouteId, ScreenEntry>>;

/*
 * Routes d'écran pas encore livrées : `RoutePlaceholder`, avec le titre et la query
 * typée de la route. Déplacer un identifiant d'ici vers `SCREEN_REGISTRY` suffit à
 * livrer l'écran.
 */
export const SCREEN_PLACEHOLDERS = [] as const satisfies readonly ScreenRouteId[];

/**
 * Garde de compilation : chaque route d'écran est soit enregistrée, soit déclarée en
 * placeholder. Si une route manque, `UncoveredScreenRoute` n'est plus `never` et
 * l'affectation échoue au typecheck (le générateur couvre aussi le cas côté script).
 */
type UncoveredScreenRoute = Exclude<
	ScreenRouteId,
	keyof typeof SCREEN_REGISTRY | (typeof SCREEN_PLACEHOLDERS)[number]
>;
export const SCREEN_COVERAGE_IS_EXHAUSTIVE: UncoveredScreenRoute extends never
	? true
	: UncoveredScreenRoute = true;

/** Entrée de registre pour un identifiant donné, ou `null` (placeholder / route auxiliaire). */
export function getScreenEntry(id: string): ScreenEntry | null {
	return Object.hasOwn(SCREEN_REGISTRY, id)
		? SCREEN_REGISTRY[id as keyof typeof SCREEN_REGISTRY]
		: null;
}

function mediaGrid(routeId: MediaGridRouteId): ScreenEntry {
	return {
		load: () => import('#lib/media-grid/MediaGridPage.svelte'),
		props: () => ({ routeId })
	};
}
