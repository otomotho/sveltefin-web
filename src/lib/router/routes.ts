// AUTO-GENERATED — ne pas éditer à la main.
// Source : src/lib/router/routes.manifest.json (jellyfin/jellyfin-web@0a580ce).
// Régénérer : node scripts/generate-routes.mjs
//
// 65 routes d'écran + 3 routes auxiliaires.
// Les routes auxiliaires couvrent l'index du dashboard, l'éditeur de métadonnées et la page de
// configuration des plugins : trois URLs de la référence qui ne sont pas des écrans à réimplémenter.

export type RouteGroup =
	| 'public'
	| 'modern'
	| 'legacy'
	| 'video'
	| 'wizard'
	| 'dashboard'
	| 'dashboard-legacy'
	| 'auxiliary';

export type AccessLevel = 'public' | 'user' | 'admin' | 'wizard';

export type RouteKind = 'async' | 'legacy' | 'video' | 'index' | 'server';

export type QueryType = 'string' | 'number' | 'boolean' | 'string[]';

export type QuerySchema = Readonly<Record<string, QueryType>>;

export interface RouteDefinition {
	readonly id: string;
	readonly path: string;
	readonly group: RouteGroup;
	readonly access: AccessLevel;
	readonly kind: RouteKind;
	/**
	 * Écran autonome de la référence (standalonePage) : pas de bandeau ni de
	 * tiroir. Donnée pure de routage, sans import de composant.
	 */
	readonly standalone?: boolean;
	readonly title: string;
	readonly params: readonly string[];
	readonly query: QuerySchema;
}

export const SCREEN_ROUTES = [
	{
		id: "forgotpassword",
		path: "forgotpassword",
		group: "public",
		access: "public",
		kind: "async",
		standalone: true,
		title: "Mot de passe oublié",
		params: [],
		query: {}
	},
	{
		id: "addserver",
		path: "addserver",
		group: "public",
		access: "public",
		kind: "legacy",
		title: "Ajouter un serveur",
		params: [],
		query: {}
	},
	{
		id: "selectserver",
		path: "selectserver",
		group: "public",
		access: "public",
		kind: "legacy",
		title: "Choisir un serveur",
		params: [],
		query: {}
	},
	{
		id: "login",
		path: "login",
		group: "public",
		access: "public",
		kind: "legacy",
		standalone: true,
		title: "Connexion",
		params: [],
		query: {
			"serverid": "string",
			"url": "string"
		}
	},
	{
		id: "forgotpasswordpin",
		path: "forgotpasswordpin",
		group: "public",
		access: "public",
		kind: "legacy",
		standalone: true,
		title: "Réinitialisation par code PIN",
		params: [],
		query: {}
	},
	{
		id: "home",
		path: "home",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Accueil",
		params: [],
		query: {}
	},
	{
		id: "homevideos",
		path: "homevideos",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Vidéos personnelles",
		params: [],
		query: {}
	},
	{
		id: "livetv",
		path: "livetv",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Télévision en direct",
		params: [],
		query: {}
	},
	{
		id: "movies",
		path: "movies",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Films",
		params: [],
		query: {}
	},
	{
		id: "music",
		path: "music",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Musique",
		params: [],
		query: {}
	},
	{
		id: "books",
		path: "books",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Livres",
		params: [],
		query: {}
	},
	{
		id: "musicvideos",
		path: "musicvideos",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Clips musicaux",
		params: [],
		query: {}
	},
	{
		id: "boxsets",
		path: "boxsets",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Coffrets",
		params: [],
		query: {}
	},
	{
		id: "playlists",
		path: "playlists",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Listes de lecture",
		params: [],
		query: {}
	},
	{
		id: "mixed",
		path: "mixed",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Contenu mixte",
		params: [],
		query: {}
	},
	{
		id: "mypreferencesdisplay",
		path: "mypreferencesdisplay",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Préférences d’affichage",
		params: [],
		query: {}
	},
	{
		id: "mypreferencesmenu",
		path: "mypreferencesmenu",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Préférences",
		params: [],
		query: {}
	},
	{
		id: "quickconnect",
		path: "quickconnect",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Connexion rapide",
		params: [],
		query: {
			"enable": "boolean"
		}
	},
	{
		id: "search",
		path: "search",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Recherche",
		params: [],
		query: {
			"query": "string",
			"parentId": "string",
			"collectionType": "string"
		}
	},
	{
		id: "tv",
		path: "tv",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Séries",
		params: [],
		query: {}
	},
	{
		id: "userprofile",
		path: "userprofile",
		group: "modern",
		access: "user",
		kind: "async",
		title: "Profil utilisateur",
		params: [],
		query: {}
	},
	{
		id: "details",
		path: "details",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Détails d’un élément",
		params: [],
		query: {
			"id": "string",
			"serverId": "string"
		}
	},
	{
		id: "list",
		path: "list",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Liste",
		params: [],
		query: {
			"id": "string",
			"type": "string",
			"parentId": "string",
			"serverId": "string"
		}
	},
	{
		id: "lyrics",
		path: "lyrics",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Paroles",
		params: [],
		query: {
			"id": "string"
		}
	},
	{
		id: "mypreferencescontrols",
		path: "mypreferencescontrols",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Préférences de contrôle",
		params: [],
		query: {}
	},
	{
		id: "mypreferenceshome",
		path: "mypreferenceshome",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Préférences d’accueil",
		params: [],
		query: {}
	},
	{
		id: "mypreferencesplayback",
		path: "mypreferencesplayback",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Préférences de lecture",
		params: [],
		query: {}
	},
	{
		id: "mypreferencessubtitles",
		path: "mypreferencessubtitles",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "Préférences de sous-titres",
		params: [],
		query: {}
	},
	{
		id: "queue",
		path: "queue",
		group: "legacy",
		access: "user",
		kind: "legacy",
		title: "File de lecture",
		params: [],
		query: {}
	},
	{
		id: "video",
		path: "video",
		group: "video",
		access: "user",
		kind: "video",
		standalone: true,
		title: "Lecteur vidéo",
		params: [],
		query: {
			"id": "string",
			"mediaSourceId": "string",
			"startPositionTicks": "number"
		}
	},
	{
		id: "wizard-start",
		path: "wizard/start",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — démarrage",
		params: [],
		query: {}
	},
	{
		id: "wizard-user",
		path: "wizard/user",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — utilisateur",
		params: [],
		query: {}
	},
	{
		id: "wizard-library",
		path: "wizard/library",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — bibliothèques",
		params: [],
		query: {}
	},
	{
		id: "wizard-remoteaccess",
		path: "wizard/remoteaccess",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — accès distant",
		params: [],
		query: {}
	},
	{
		id: "wizard-settings",
		path: "wizard/settings",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — paramètres",
		params: [],
		query: {}
	},
	{
		id: "wizard-finish",
		path: "wizard/finish",
		group: "wizard",
		access: "wizard",
		kind: "legacy",
		standalone: true,
		title: "Assistant — fin",
		params: [],
		query: {}
	},
	{
		id: "dashboard-activity",
		path: "dashboard/activity",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Activité",
		params: [],
		query: {}
	},
	{
		id: "dashboard-backups",
		path: "dashboard/backups",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Sauvegardes",
		params: [],
		query: {}
	},
	{
		id: "dashboard-branding",
		path: "dashboard/branding",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Image de marque",
		params: [],
		query: {}
	},
	{
		id: "dashboard-devices",
		path: "dashboard/devices",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Appareils",
		params: [],
		query: {}
	},
	{
		id: "dashboard-settings",
		path: "dashboard/settings",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Paramètres du serveur",
		params: [],
		query: {}
	},
	{
		id: "dashboard-keys",
		path: "dashboard/keys",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Clés d’accès",
		params: [],
		query: {}
	},
	{
		id: "dashboard-libraries",
		path: "dashboard/libraries",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Bibliothèques",
		params: [],
		query: {}
	},
	{
		id: "dashboard-libraries-display",
		path: "dashboard/libraries/display",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Affichage des bibliothèques",
		params: [],
		query: {}
	},
	{
		id: "dashboard-libraries-metadata",
		path: "dashboard/libraries/metadata",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Métadonnées des bibliothèques",
		params: [],
		query: {}
	},
	{
		id: "dashboard-libraries-nfo",
		path: "dashboard/libraries/nfo",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Paramètres NFO",
		params: [],
		query: {}
	},
	{
		id: "dashboard-livetv",
		path: "dashboard/livetv",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Télévision en direct (administration)",
		params: [],
		query: {}
	},
	{
		id: "dashboard-livetv-recordings",
		path: "dashboard/livetv/recordings",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Enregistrements TV",
		params: [],
		query: {}
	},
	{
		id: "dashboard-logs",
		path: "dashboard/logs",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Journaux",
		params: [],
		query: {}
	},
	{
		id: "dashboard-logs-file",
		path: "dashboard/logs/:file",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Fichier de journal",
		params: ["file"],
		query: {}
	},
	{
		id: "dashboard-networking",
		path: "dashboard/networking",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Réseau",
		params: [],
		query: {}
	},
	{
		id: "dashboard-playback-resume",
		path: "dashboard/playback/resume",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Reprise de lecture",
		params: [],
		query: {}
	},
	{
		id: "dashboard-playback-streaming",
		path: "dashboard/playback/streaming",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Diffusion",
		params: [],
		query: {}
	},
	{
		id: "dashboard-playback-transcoding",
		path: "dashboard/playback/transcoding",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Transcodage",
		params: [],
		query: {}
	},
	{
		id: "dashboard-playback-trickplay",
		path: "dashboard/playback/trickplay",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Trickplay",
		params: [],
		query: {}
	},
	{
		id: "dashboard-plugins",
		path: "dashboard/plugins",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Plugins",
		params: [],
		query: {}
	},
	{
		id: "dashboard-plugins-plugin",
		path: "dashboard/plugins/:pluginId",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Plugin",
		params: ["pluginId"],
		query: {
			"tab": "string"
		}
	},
	{
		id: "dashboard-plugins-repositories",
		path: "dashboard/plugins/repositories",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Dépôts de plugins",
		params: [],
		query: {}
	},
	{
		id: "dashboard-tasks",
		path: "dashboard/tasks",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Tâches planifiées",
		params: [],
		query: {}
	},
	{
		id: "dashboard-tasks-task",
		path: "dashboard/tasks/:id",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Tâche planifiée",
		params: ["id"],
		query: {}
	},
	{
		id: "dashboard-users",
		path: "dashboard/users",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Utilisateurs",
		params: [],
		query: {}
	},
	{
		id: "dashboard-users-add",
		path: "dashboard/users/add",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Ajouter un utilisateur",
		params: [],
		query: {}
	},
	{
		id: "dashboard-users-tab",
		path: "dashboard/users/:userId/:tab",
		group: "dashboard",
		access: "admin",
		kind: "async",
		title: "Utilisateur",
		params: ["userId", "tab"],
		query: {}
	},
	{
		id: "dashboard-livetv-guide",
		path: "dashboard/livetv/guide",
		group: "dashboard-legacy",
		access: "admin",
		kind: "legacy",
		title: "Guide TV",
		params: [],
		query: {}
	},
	{
		id: "dashboard-livetv-tuner",
		path: "dashboard/livetv/tuner",
		group: "dashboard-legacy",
		access: "admin",
		kind: "legacy",
		title: "Tuner TV",
		params: [],
		query: {}
	}
] as const satisfies readonly RouteDefinition[];

export type ScreenRoute = (typeof SCREEN_ROUTES)[number];
export type ScreenRouteId = ScreenRoute['id'];

export const AUXILIARY_ROUTES = [
	{
		id: "dashboard",
		path: "dashboard",
		group: "auxiliary",
		access: "admin",
		kind: "index",
		title: "Tableau de bord",
		params: [],
		query: {}
	},
	{
		id: "metadata",
		path: "metadata",
		group: "auxiliary",
		access: "admin",
		kind: "legacy",
		title: "Éditeur de métadonnées",
		params: [],
		query: {
			"id": "string"
		}
	},
	{
		id: "configurationpage",
		path: "configurationpage",
		group: "auxiliary",
		access: "admin",
		kind: "server",
		title: "Configuration d’un plugin",
		params: [],
		query: {
			"id": "string",
			"name": "string"
		}
	}
] as const satisfies readonly RouteDefinition[];

export type AuxiliaryRoute = (typeof AUXILIARY_ROUTES)[number];
export type AuxiliaryRouteId = AuxiliaryRoute['id'];

export type RouteId = ScreenRouteId | AuxiliaryRouteId;

export const ROUTES: readonly RouteDefinition[] = [...SCREEN_ROUTES, ...AUXILIARY_ROUTES];

export const SCREEN_ROUTE_COUNT = SCREEN_ROUTES.length;
export const AUXILIARY_ROUTE_COUNT = AUXILIARY_ROUTES.length;
export const ROUTE_COUNT = ROUTES.length;
