/**
 * Titre du document (`document.title`), piloté par la route et l'item affiché.
 *
 * L'audit P1-6 a relevé un titre figé sur « Sveltefin — Skeleton » : onglets,
 * historique et lecteurs d'écran ne distinguaient aucune page. Deux sources :
 *
 * - la route courante, traduite par le catalogue (`routeTitleKey`) ;
 * - un écran peut poser le nom de son item (`setPageTitle`), prioritaire :
 *   la fiche et le lecteur affichent le nom du média, comme jellyfin-web.
 *
 * L'état vit dans un module à runes : `+layout.svelte` le lit dans un
 * `<svelte:head>` réactif, sans que chaque écran touche au DOM.
 */

/** Clé i18n du titre pour les écrans qui en ont une ; `null` sinon. */
const ROUTE_TITLE_KEYS: Readonly<Record<string, string>> = {
	home: 'Home',
	homevideos: 'HeaderVideos',
	livetv: 'LiveTV',
	movies: 'Movies',
	music: 'TabMusic',
	books: 'Books',
	musicvideos: 'MusicVideos',
	boxsets: 'Collections',
	playlists: 'Playlists',
	mixed: 'MixedMoviesShows',
	search: 'Search',
	tv: 'Shows',
	userprofile: 'Profile',
	list: 'List',
	lyrics: 'Lyrics',
	queue: 'App.PageTitle.Queue',
	mypreferencesmenu: 'Settings',
	mypreferencesdisplay: 'Display',
	mypreferencescontrols: 'Controls',
	mypreferenceshome: 'App.PageTitle.Preferences',
	mypreferencesplayback: 'App.PageTitle.Playback',
	mypreferencessubtitles: 'Subtitles',
	login: 'App.PageTitle.SignIn',
	addserver: 'App.PageTitle.AddServer',
	selectserver: 'SelectServer',
	forgotpassword: 'App.PageTitle.ForgotPassword',
	details: 'App.PageTitle.ItemDetails',
	video: 'App.PageTitle.Player',
	'wizard-start': 'App.PageTitle.Setup',
	'wizard-user': 'App.PageTitle.Setup',
	'wizard-library': 'App.PageTitle.Setup',
	'wizard-remoteaccess': 'App.PageTitle.Setup',
	'wizard-settings': 'App.PageTitle.Setup',
	'wizard-finish': 'App.PageTitle.Setup'
};

export function routeTitleKey(routeId: string | null | undefined): string | null {
	if (!routeId) return null;
	return ROUTE_TITLE_KEYS[routeId] ?? null;
}

let itemTitle = $state<string | null>(null);

export const pageTitle = {
	/** Nom de l'item posé par l'écran courant, `null` si aucun. */
	get item(): string | null {
		return itemTitle;
	},
	set(title: string | null): void {
		itemTitle = title && title.trim().length > 0 ? title.trim() : null;
	},
	clear(): void {
		itemTitle = null;
	}
};
