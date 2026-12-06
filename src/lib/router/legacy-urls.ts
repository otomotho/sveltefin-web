// Table de correspondance des URLs legacy (issue #70).
//
// La référence est `jellyfin-web@6d967b1` : `src/apps/{legacy,modern,dashboard,wizard}/routes`
// et `src/apps/legacy/controllers/**`. Chaque URL historique est classée :
//
// - `screen` : rendue par un écran de notre registre (`screens.ts`) ;
// - `redirect` : normalisée vers un autre hash (`.html`, `#!/`, alias, ancien catalogue) ;
// - `placeholder` : route connue mais écran pas encore livré (`forgotpassword*`) ;
// - `divergence` : l'URL résout vers un écran, mais une partie de la sémantique
//   de la référence n'est pas reprise (ADR-0012).
//
// La table committée pour les humains est `docs/legacy-routes.md` ; un test refuse
// toute divergence entre les deux (même nombre de lignes, mêmes cibles).

export type LegacyUrlStatus = 'screen' | 'redirect' | 'placeholder' | 'divergence';

export interface LegacyUrlEntry {
	/** Motif de l'URL historique, paramètres écrits `…`. */
	readonly legacy: string;
	/** Hash concret utilisé par les tests (paramètres renseignés). */
	readonly sample: string;
	/** Identifiant de route attendu après résolution. */
	readonly routeId: string;
	/** Chemin canonique cible, paramètres écrits `:param`. */
	readonly target: string;
	readonly status: LegacyUrlStatus;
	/** Contrôleur de la référence, `null` pour une route moderne/sans contrôleur. */
	readonly controller: string | null;
	/** Précision affichée dans la table (divergence, alias, ancien format…). */
	readonly note?: string;
}

/**
 * Alias de chemins appliqués par `normalize.ts` avant le matching.
 *
 * Deux familles :
 * - le seul `Navigate` de la référence hors index (`dashboard/plugins/catalog`) ;
 * - les anciens chemins `wizard<étape>` listés dans `PUBLIC_PATHS`
 *   (`apps/legacy/components/router/appRouter.js`), conservés pour les favoris
 *   antérieurs au format `wizard/<étape>`.
 */
export interface LegacyPathAlias {
	readonly from: string;
	readonly to: string;
}

export const LEGACY_PATH_ALIASES: readonly LegacyPathAlias[] = [
	{ from: 'dashboard/plugins/catalog', to: 'dashboard/plugins' },
	{ from: 'wizardstart', to: 'wizard/start' },
	{ from: 'wizarduser', to: 'wizard/user' },
	{ from: 'wizardlibrary', to: 'wizard/library' },
	{ from: 'wizardsettings', to: 'wizard/settings' },
	{ from: 'wizardremoteaccess', to: 'wizard/remoteaccess' },
	{ from: 'wizardfinish', to: 'wizard/finish' }
];

const ALIASES = new Map(LEGACY_PATH_ALIASES.map((alias) => [alias.from, alias.to]));

/** Cible d'un alias de chemin, ou `undefined`. */
export function legacyAliasFor(path: string): string | undefined {
	return ALIASES.get(path);
}

/** Entrée de table courte pour les cas sans subtilité. */
function screen(
	legacy: string,
	sample: string,
	routeId: string,
	target: string,
	controller: string | null,
	note?: string
): LegacyUrlEntry {
	return { legacy, sample, routeId, target, status: 'screen', controller, note };
}

/** Redirection (format ou alias) vers un hash canonique. */
function redirect(
	legacy: string,
	sample: string,
	routeId: string,
	target: string,
	controller: string | null,
	note: string
): LegacyUrlEntry {
	return { legacy, sample, routeId, target, status: 'redirect', controller, note };
}

/** URL qui résout mais dont une partie de la sémantique est assumée différente. */
function divergence(
	legacy: string,
	sample: string,
	routeId: string,
	target: string,
	controller: string | null,
	note: string
): LegacyUrlEntry {
	return { legacy, sample, routeId, target, status: 'divergence', controller, note };
}

function placeholder(
	legacy: string,
	sample: string,
	routeId: string,
	target: string,
	controller: string | null
): LegacyUrlEntry {
	return {
		legacy,
		sample,
		routeId,
		target,
		status: 'placeholder',
		controller,
		note: 'placeholder explicite (écran à venir)'
	};
}

export const LEGACY_URL_ENTRIES: readonly LegacyUrlEntry[] = [
	// ── Formats historiques ────────────────────────────────────────────────────
	redirect('#/', '#/', 'home', '#/home', null, 'index → accueil'),
	redirect('#!/', '#!/', 'home', '#/home', null, 'bang redirect vide'),
	redirect('#!/home', '#!/home', 'home', '#/home', null, 'bang redirect'),
	redirect('#/!/home', '#/!/home', 'home', '#/home', null, 'bang redirect alternatif'),
	redirect('#/home.html', '#/home.html', 'home', '#/home', null, 'suffixe .html'),

	// ── Session publique ──────────────────────────────────────────────────────
	screen('#/login', '#/login', 'login', '#/login', 'session/login/index'),
	screen(
		'#/login?serverid=…&url=…',
		'#/login?serverid=demo&url=%23%2Fhome',
		'login',
		'#/login',
		'session/login/index',
		'query transmise à l’écran'
	),
	redirect(
		'#/login.html?serverid=…&url=…',
		'#/login.html?serverid=demo&url=%23%2Fhome',
		'login',
		'#/login',
		'session/login/index',
		'suffixe .html, query conservée'
	),
	screen('#/addserver', '#/addserver', 'addserver', '#/addserver', 'session/addServer/index'),
	redirect(
		'#/addserver.html',
		'#/addserver.html',
		'addserver',
		'#/addserver',
		'session/addServer/index',
		'suffixe .html'
	),
	screen(
		'#/selectserver',
		'#/selectserver',
		'selectserver',
		'#/selectserver',
		'session/selectServer/index'
	),
	divergence(
		'#/selectserver?showuser=…',
		'#/selectserver?showuser=1',
		'selectserver',
		'#/selectserver',
		'session/selectServer/index',
		'`showuser` ne change que la classe CSS de la page, non repris'
	),
	placeholder(
		'#/forgotpassword',
		'#/forgotpassword',
		'forgotpassword',
		'#/forgotpassword',
		'session/forgotPassword'
	),
	redirect(
		'#/forgotpassword.html',
		'#/forgotpassword.html',
		'forgotpassword',
		'#/forgotpassword',
		'session/forgotPassword',
		'suffixe .html'
	),
	placeholder(
		'#/forgotpasswordpin',
		'#/forgotpasswordpin',
		'forgotpasswordpin',
		'#/forgotpasswordpin',
		'session/resetPassword/index'
	),
	redirect(
		'#/forgotpasswordpin.html',
		'#/forgotpasswordpin.html',
		'forgotpasswordpin',
		'#/forgotpasswordpin',
		'session/resetPassword/index',
		'suffixe .html'
	),

	// ── Assistant de démarrage ────────────────────────────────────────────────
	redirect('#/wizard', '#/wizard', 'wizard-start', '#/wizard/start', null, 'index → start'),
	screen('#/wizard/start', '#/wizard/start', 'wizard-start', '#/wizard/start', 'start/index'),
	screen('#/wizard/user', '#/wizard/user', 'wizard-user', '#/wizard/user', 'user/index'),
	screen('#/wizard/library', '#/wizard/library', 'wizard-library', '#/wizard/library', 'library'),
	screen(
		'#/wizard/settings',
		'#/wizard/settings',
		'wizard-settings',
		'#/wizard/settings',
		'settings/index'
	),
	screen(
		'#/wizard/remoteaccess',
		'#/wizard/remoteaccess',
		'wizard-remoteaccess',
		'#/wizard/remoteaccess',
		'remote/index'
	),
	screen('#/wizard/finish', '#/wizard/finish', 'wizard-finish', '#/wizard/finish', 'finish/index'),
	redirect(
		'#/wizardstart.html',
		'#/wizardstart.html',
		'wizard-start',
		'#/wizard/start',
		'start/index',
		'ancien format .html'
	),
	redirect(
		'#/wizardstart',
		'#/wizardstart',
		'wizard-start',
		'#/wizard/start',
		'start/index',
		'alias historique (PUBLIC_PATHS)'
	),
	redirect(
		'#/wizarduser.html',
		'#/wizarduser.html',
		'wizard-user',
		'#/wizard/user',
		'user/index',
		'ancien format .html'
	),
	redirect(
		'#/wizarduser',
		'#/wizarduser',
		'wizard-user',
		'#/wizard/user',
		'user/index',
		'alias historique (PUBLIC_PATHS)'
	),
	redirect(
		'#/wizardlibrary.html',
		'#/wizardlibrary.html',
		'wizard-library',
		'#/wizard/library',
		'library',
		'ancien format .html'
	),
	redirect(
		'#/wizardlibrary',
		'#/wizardlibrary',
		'wizard-library',
		'#/wizard/library',
		'library',
		'alias historique (PUBLIC_PATHS)'
	),
	redirect(
		'#/wizardsettings.html',
		'#/wizardsettings.html',
		'wizard-settings',
		'#/wizard/settings',
		'settings/index',
		'ancien format .html'
	),
	redirect(
		'#/wizardsettings',
		'#/wizardsettings',
		'wizard-settings',
		'#/wizard/settings',
		'settings/index',
		'alias historique (PUBLIC_PATHS)'
	),
	redirect(
		'#/wizardremoteaccess.html',
		'#/wizardremoteaccess.html',
		'wizard-remoteaccess',
		'#/wizard/remoteaccess',
		'remote/index',
		'ancien format .html'
	),
	redirect(
		'#/wizardremoteaccess',
		'#/wizardremoteaccess',
		'wizard-remoteaccess',
		'#/wizard/remoteaccess',
		'remote/index',
		'alias historique (PUBLIC_PATHS)'
	),
	redirect(
		'#/wizardfinish.html',
		'#/wizardfinish.html',
		'wizard-finish',
		'#/wizard/finish',
		'finish/index',
		'ancien format .html'
	),
	redirect(
		'#/wizardfinish',
		'#/wizardfinish',
		'wizard-finish',
		'#/wizard/finish',
		'finish/index',
		'alias historique (PUBLIC_PATHS)'
	),

	// ── Accueil et préférences ────────────────────────────────────────────────
	screen('#/home', '#/home', 'home', '#/home', 'home'),
	divergence(
		'#/home?tab=…',
		'#/home?tab=1',
		'home',
		'#/home',
		'home + hometab + favorites',
		'onglets « accueil / favoris » internes, non portés par l’URL'
	),
	screen(
		'#/mypreferencesmenu',
		'#/mypreferencesmenu',
		'mypreferencesmenu',
		'#/mypreferencesmenu',
		'user/settings'
	),
	redirect(
		'#/mypreferencesmenu.html',
		'#/mypreferencesmenu.html',
		'mypreferencesmenu',
		'#/mypreferencesmenu',
		'user/settings',
		'suffixe .html'
	),
	screen(
		'#/mypreferencesdisplay',
		'#/mypreferencesdisplay',
		'mypreferencesdisplay',
		'#/mypreferencesdisplay',
		'user/display/index'
	),
	redirect(
		'#/mypreferencesdisplay.html',
		'#/mypreferencesdisplay.html',
		'mypreferencesdisplay',
		'#/mypreferencesdisplay',
		'user/display/index',
		'suffixe .html'
	),
	screen(
		'#/mypreferenceshome',
		'#/mypreferenceshome',
		'mypreferenceshome',
		'#/mypreferenceshome',
		'user/home/index'
	),
	redirect(
		'#/mypreferenceshome.html',
		'#/mypreferenceshome.html',
		'mypreferenceshome',
		'#/mypreferenceshome',
		'user/home/index',
		'suffixe .html'
	),
	screen(
		'#/mypreferencesplayback',
		'#/mypreferencesplayback',
		'mypreferencesplayback',
		'#/mypreferencesplayback',
		'user/playback/index'
	),
	redirect(
		'#/mypreferencesplayback.html',
		'#/mypreferencesplayback.html',
		'mypreferencesplayback',
		'#/mypreferencesplayback',
		'user/playback/index',
		'suffixe .html'
	),
	screen(
		'#/mypreferencessubtitles',
		'#/mypreferencessubtitles',
		'mypreferencessubtitles',
		'#/mypreferencessubtitles',
		'user/subtitles/index'
	),
	redirect(
		'#/mypreferencessubtitles.html',
		'#/mypreferencessubtitles.html',
		'mypreferencessubtitles',
		'#/mypreferencessubtitles',
		'user/subtitles/index',
		'suffixe .html'
	),
	screen(
		'#/mypreferencescontrols',
		'#/mypreferencescontrols',
		'mypreferencescontrols',
		'#/mypreferencescontrols',
		'user/controls/index'
	),
	redirect(
		'#/mypreferencescontrols.html',
		'#/mypreferencescontrols.html',
		'mypreferencescontrols',
		'#/mypreferencescontrols',
		'user/controls/index',
		'suffixe .html'
	),
	screen('#/userprofile', '#/userprofile', 'userprofile', '#/userprofile', 'user/userprofile'),
	redirect(
		'#/userprofile.html',
		'#/userprofile.html',
		'userprofile',
		'#/userprofile',
		'user/userprofile',
		'suffixe .html'
	),
	screen(
		'#/quickconnect?enable=…',
		'#/quickconnect?enable=true',
		'quickconnect',
		'#/quickconnect',
		'quickConnect'
	),
	redirect(
		'#/quickconnect.html?enable=…',
		'#/quickconnect.html?enable=true',
		'quickconnect',
		'#/quickconnect',
		'quickConnect',
		'suffixe .html, query conservée'
	),

	// ── Détails, listes, lecture ──────────────────────────────────────────────
	screen('#/details?id=…', '#/details?id=demo', 'details', '#/details', 'itemDetails/index'),
	screen(
		'#/details?id=…&serverId=…',
		'#/details?id=demo&serverId=srv',
		'details',
		'#/details',
		'itemDetails/index',
		'`serverId` conservé mais ignoré (session mono-serveur)'
	),
	redirect(
		'#/details.html?id=…',
		'#/details.html?id=demo',
		'details',
		'#/details',
		'itemDetails/index',
		'suffixe .html, query conservée'
	),
	divergence(
		'#/details?genre=…',
		'#/details?genre=Action',
		'details',
		'#/details',
		'itemDetails/index',
		'item virtuel « genre » non repris : `id` requis'
	),
	divergence(
		'#/details?musicgenre=…',
		'#/details?musicgenre=Rock',
		'details',
		'#/details',
		'itemDetails/index',
		'item virtuel « genre musical » non repris'
	),
	divergence(
		'#/details?musicartist=…',
		'#/details?musicartist=Artist',
		'details',
		'#/details',
		'itemDetails/index',
		'item virtuel « artiste » non repris'
	),
	divergence(
		'#/details?seriesTimerId=…',
		'#/details?seriesTimerId=timer',
		'details',
		'#/details',
		'itemDetails/index',
		'item virtuel « série programmée » non repris'
	),
	screen('#/list?id=…', '#/list?id=demo', 'list', '#/list', 'list'),
	screen('#/list?type=…', '#/list?type=Movie', 'list', '#/list', 'list'),
	screen(
		'#/list?parentId=…&serverId=…',
		'#/list?parentId=demo&serverId=srv',
		'list',
		'#/list',
		'list',
		'`serverId` conservé mais ignoré (session mono-serveur)'
	),
	redirect(
		'#/list.html?type=…',
		'#/list.html?type=Movie',
		'list',
		'#/list',
		'list',
		'suffixe .html, query conservée'
	),
	divergence(
		'#/list?type=nextup',
		'#/list?type=nextup',
		'list',
		'#/list',
		'list',
		'`nextup` a un endpoint dédié dans la référence, non repris'
	),
	divergence(
		'#/list?type=Recordings',
		'#/list?type=Recordings',
		'list',
		'#/list',
		'list',
		'enregistrements TV : onglet Live TV non repris en liste'
	),
	divergence(
		'#/list?IsFavorite=true&IsMovie=true&startIndex=40',
		'#/list?IsFavorite=true&IsMovie=true&startIndex=40',
		'list',
		'#/list',
		'list',
		'filtres legacy bruts conservés, non typés par le manifeste'
	),
	screen('#/lyrics?id=…', '#/lyrics?id=demo', 'lyrics', '#/lyrics', 'lyrics'),
	redirect(
		'#/lyrics.html?id=…',
		'#/lyrics.html?id=demo',
		'lyrics',
		'#/lyrics',
		'lyrics',
		'suffixe .html, query conservée'
	),
	screen(
		'#/video?id=…&mediaSourceId=…&startPositionTicks=…',
		'#/video?id=demo&mediaSourceId=src&startPositionTicks=120',
		'video',
		'#/video',
		'playback/video/index'
	),
	redirect(
		'#/video.html?id=…',
		'#/video.html?id=demo',
		'video',
		'#/video',
		'playback/video/index',
		'suffixe .html, query conservée'
	),
	screen('#/queue', '#/queue', 'queue', '#/queue', 'playback/queue/index'),
	redirect(
		'#/queue.html',
		'#/queue.html',
		'queue',
		'#/queue',
		'playback/queue/index',
		'suffixe .html'
	),

	// ── Bibliothèques ─────────────────────────────────────────────────────────
	screen('#/movies', '#/movies', 'movies', '#/movies', 'movies/moviesrecommended'),
	divergence(
		'#/movies?tab=…',
		'#/movies?tab=3',
		'movies',
		'#/movies',
		'movies/moviesrecommended + moviecollections + moviegenres + movies',
		'onglets Suggestions/Collections/Genres internes, non portés par l’URL'
	),
	screen(
		'#/movies?topParentId=…',
		'#/movies?topParentId=demo',
		'movies',
		'#/movies',
		'movies/moviesrecommended',
		'périmètre de bibliothèque conservé'
	),
	redirect(
		'#/movies.html',
		'#/movies.html',
		'movies',
		'#/movies',
		'movies/moviesrecommended',
		'suffixe .html'
	),
	screen('#/tv', '#/tv', 'tv', '#/tv', 'shows/tvrecommended'),
	divergence(
		'#/tv?tab=…',
		'#/tv?tab=5',
		'tv',
		'#/tv',
		'shows/tvrecommended + episodes + tvgenres + tvshows + tvstudios + tvupcoming',
		'onglets Épisodes/Genres/Chaînes internes, non portés par l’URL'
	),
	redirect('#/tv.html', '#/tv.html', 'tv', '#/tv', 'shows/tvrecommended', 'suffixe .html'),
	screen('#/music', '#/music', 'music', '#/music', 'music/musicrecommended'),
	divergence(
		'#/music?tab=…',
		'#/music?tab=2',
		'music',
		'#/music',
		'music/musicrecommended + albums/artistes/genres/playlists/songs',
		'onglets internes (non portés par l’URL)'
	),
	redirect(
		'#/music.html',
		'#/music.html',
		'music',
		'#/music',
		'music/musicrecommended',
		'suffixe .html'
	),
	screen('#/livetv', '#/livetv', 'livetv', '#/livetv', 'livetv/livetvsuggested'),
	screen(
		'#/livetv?tab=guide',
		'#/livetv?tab=guide',
		'livetv',
		'#/livetv',
		'livetv/livetvguide',
		'alias de l’index 1 (Guide)'
	),
	screen(
		'#/livetv?tab=…',
		'#/livetv?tab=2',
		'livetv',
		'#/livetv',
		'livetv/livetvsuggested + guide + channels + recordings + schedule + seriestimers',
		'six onglets de la référence, portés par `?tab=` (index 0-5 ou nom)'
	),
	redirect(
		'#/livetv.html',
		'#/livetv.html',
		'livetv',
		'#/livetv',
		'livetv/livetvsuggested',
		'suffixe .html'
	),
	screen('#/homevideos', '#/homevideos', 'homevideos', '#/homevideos', 'homevideos'),
	redirect(
		'#/homevideos.html',
		'#/homevideos.html',
		'homevideos',
		'#/homevideos',
		'homevideos',
		'suffixe .html'
	),
	screen('#/books', '#/books', 'books', '#/books', 'books'),
	redirect('#/books.html', '#/books.html', 'books', '#/books', 'books', 'suffixe .html'),
	screen('#/musicvideos', '#/musicvideos', 'musicvideos', '#/musicvideos', 'musicvideos'),
	redirect(
		'#/musicvideos.html',
		'#/musicvideos.html',
		'musicvideos',
		'#/musicvideos',
		'musicvideos',
		'suffixe .html'
	),
	screen('#/boxsets', '#/boxsets', 'boxsets', '#/boxsets', 'boxsets'),
	redirect('#/boxsets.html', '#/boxsets.html', 'boxsets', '#/boxsets', 'boxsets', 'suffixe .html'),
	screen('#/playlists', '#/playlists', 'playlists', '#/playlists', 'playlists'),
	redirect(
		'#/playlists.html',
		'#/playlists.html',
		'playlists',
		'#/playlists',
		'playlists',
		'suffixe .html'
	),
	screen('#/mixed', '#/mixed', 'mixed', '#/mixed', 'mixed'),
	redirect('#/mixed.html', '#/mixed.html', 'mixed', '#/mixed', 'mixed', 'suffixe .html'),
	screen(
		'#/search?query=…&collectionType=…&parentId=…',
		'#/search?query=matrix&collectionType=movies&parentId=demo',
		'search',
		'#/search',
		'search'
	),
	redirect(
		'#/search.html?query=…',
		'#/search.html?query=matrix',
		'search',
		'#/search',
		'search',
		'suffixe .html, query conservée'
	),

	// ── Tableau de bord ───────────────────────────────────────────────────────
	screen('#/dashboard', '#/dashboard', 'dashboard', '#/dashboard', null),
	screen(
		'#/dashboard/activity',
		'#/dashboard/activity',
		'dashboard-activity',
		'#/dashboard/activity',
		'activity'
	),
	screen(
		'#/dashboard/backups',
		'#/dashboard/backups',
		'dashboard-backups',
		'#/dashboard/backups',
		'backups'
	),
	screen(
		'#/dashboard/branding',
		'#/dashboard/branding',
		'dashboard-branding',
		'#/dashboard/branding',
		'branding'
	),
	screen(
		'#/dashboard/devices',
		'#/dashboard/devices',
		'dashboard-devices',
		'#/dashboard/devices',
		'devices'
	),
	screen(
		'#/dashboard/settings',
		'#/dashboard/settings',
		'dashboard-settings',
		'#/dashboard/settings',
		'settings'
	),
	screen('#/dashboard/keys', '#/dashboard/keys', 'dashboard-keys', '#/dashboard/keys', 'keys'),
	screen(
		'#/dashboard/libraries',
		'#/dashboard/libraries',
		'dashboard-libraries',
		'#/dashboard/libraries',
		'libraries'
	),
	screen(
		'#/dashboard/libraries/display',
		'#/dashboard/libraries/display',
		'dashboard-libraries-display',
		'#/dashboard/libraries/display',
		'libraries/display'
	),
	screen(
		'#/dashboard/libraries/metadata',
		'#/dashboard/libraries/metadata',
		'dashboard-libraries-metadata',
		'#/dashboard/libraries/metadata',
		'libraries/metadata'
	),
	screen(
		'#/dashboard/libraries/nfo',
		'#/dashboard/libraries/nfo',
		'dashboard-libraries-nfo',
		'#/dashboard/libraries/nfo',
		'libraries/nfo'
	),
	screen(
		'#/dashboard/livetv',
		'#/dashboard/livetv',
		'dashboard-livetv',
		'#/dashboard/livetv',
		'livetv'
	),
	screen(
		'#/dashboard/livetv/recordings',
		'#/dashboard/livetv/recordings',
		'dashboard-livetv-recordings',
		'#/dashboard/livetv/recordings',
		'livetv/recordings'
	),
	screen('#/dashboard/logs', '#/dashboard/logs', 'dashboard-logs', '#/dashboard/logs', 'logs'),
	screen(
		'#/dashboard/logs/:file',
		'#/dashboard/logs/legacy-demo.log',
		'dashboard-logs-file',
		'#/dashboard/logs/:file',
		'logs/file'
	),
	screen(
		'#/dashboard/networking',
		'#/dashboard/networking',
		'dashboard-networking',
		'#/dashboard/networking',
		'networking'
	),
	screen(
		'#/dashboard/playback/resume',
		'#/dashboard/playback/resume',
		'dashboard-playback-resume',
		'#/dashboard/playback/resume',
		'playback/resume'
	),
	screen(
		'#/dashboard/playback/streaming',
		'#/dashboard/playback/streaming',
		'dashboard-playback-streaming',
		'#/dashboard/playback/streaming',
		'playback/streaming'
	),
	screen(
		'#/dashboard/playback/transcoding',
		'#/dashboard/playback/transcoding',
		'dashboard-playback-transcoding',
		'#/dashboard/playback/transcoding',
		'playback/transcoding'
	),
	screen(
		'#/dashboard/playback/trickplay',
		'#/dashboard/playback/trickplay',
		'dashboard-playback-trickplay',
		'#/dashboard/playback/trickplay',
		'playback/trickplay'
	),
	screen(
		'#/dashboard/plugins',
		'#/dashboard/plugins',
		'dashboard-plugins',
		'#/dashboard/plugins',
		'plugins'
	),
	screen(
		'#/dashboard/plugins/:pluginId',
		'#/dashboard/plugins/demo-plugin',
		'dashboard-plugins-plugin',
		'#/dashboard/plugins/:pluginId',
		'plugins/plugin'
	),
	screen(
		'#/dashboard/plugins/repositories',
		'#/dashboard/plugins/repositories',
		'dashboard-plugins-repositories',
		'#/dashboard/plugins/repositories',
		'plugins/repositories'
	),
	redirect(
		'#/dashboard/plugins/catalog',
		'#/dashboard/plugins/catalog',
		'dashboard-plugins',
		'#/dashboard/plugins',
		null,
		'seul Navigate de la référence hors index'
	),
	screen('#/dashboard/tasks', '#/dashboard/tasks', 'dashboard-tasks', '#/dashboard/tasks', 'tasks'),
	screen(
		'#/dashboard/tasks/:id',
		'#/dashboard/tasks/demo-task',
		'dashboard-tasks-task',
		'#/dashboard/tasks/:id',
		'tasks/task'
	),
	screen('#/dashboard/users', '#/dashboard/users', 'dashboard-users', '#/dashboard/users', 'users'),
	screen(
		'#/dashboard/users/add',
		'#/dashboard/users/add',
		'dashboard-users-add',
		'#/dashboard/users/add',
		'users/add'
	),
	screen(
		'#/dashboard/users/:userId/:tab',
		'#/dashboard/users/demo-user/access',
		'dashboard-users-tab',
		'#/dashboard/users/:userId/:tab',
		'users/:userId/:tab'
	),
	screen(
		'#/dashboard/livetv/guide',
		'#/dashboard/livetv/guide',
		'dashboard-livetv-guide',
		'#/dashboard/livetv/guide',
		'livetvguideprovider'
	),
	screen(
		'#/dashboard/livetv/tuner',
		'#/dashboard/livetv/tuner',
		'dashboard-livetv-tuner',
		'#/dashboard/livetv/tuner',
		'livetvtuner'
	),
	screen(
		'#/metadata?id=…',
		'#/metadata?id=demo',
		'metadata',
		'#/metadata',
		'edititemmetadata',
		'la référence sélectionne l’item via la barre latérale ; `?id=` est notre entrée'
	),
	screen(
		'#/configurationpage?id=…&name=…',
		'#/configurationpage?id=demo&name=Demo',
		'configurationpage',
		'#/configurationpage',
		null,
		'iframe servie par le serveur `/web/configurationpage`'
	)
];

/** Nombre de cas de la table (utilisé par la doc et les tests). */
export const LEGACY_URL_COUNT = LEGACY_URL_ENTRIES.length;
