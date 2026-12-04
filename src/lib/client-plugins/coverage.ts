/**
 * Couverture des 15 plugins client de la référence (#72).
 *
 * `jellyfin-web@6d967b1` charge 15 modules internes via `pluginManager`
 * (`src/components/pluginManager.js` + `config.json.plugins`). Ce ne sont pas des
 * plugins tiers : ce sont des briques du client, accrochées à `playbackManager`, au
 * DOM de la référence et à quatre points d'extension seulement
 * (`PluginType.MediaPlayer`, `PreplayIntercept`, `Screensaver`, `SyncPlay`).
 *
 * La décision (ADR-0013) est de **réimplémenter nativement** chaque brique utile et
 * de **diverger explicitement** sur le mécanisme : aucun module de plugin n'est
 * chargé, `registerPlugin` / `pluginManager` n'existent pas. Cette table est la
 * source de vérité de la couverture : elle sert au diagnostic de démarrage (un
 * `config.json` qui demande un plugin inconnu est signalé, pas exécuté) et au test
 * qui vérifie que chaque plugin a bien un équivalent natif ou un écart tracé.
 */

/** Types de la référence (`src/constants/pluginType.ts`). */
export type ClientPluginKind = 'mediaplayer' | 'preplayintercept' | 'screensaver' | 'syncplay';

/**
 * `native` : la brique est réimplémentée et testée dans ce dépôt.
 * `gap` : aucun équivalent natif ; l'écart est assumé et tracé.
 */
export type ClientPluginStatus = 'native' | 'gap';

export interface ClientPluginCoverage {
	/** Identifiant à l'exécution dans la référence (`plugin.id`). */
	readonly id: string;
	/** Entrée telle qu'elle apparaît dans `config.json.plugins`. */
	readonly spec: string;
	readonly kind: ClientPluginKind;
	readonly status: ClientPluginStatus;
	/** Point d'extension utilisé dans la référence. */
	readonly hook: string;
	/** Effet visible pour l'utilisateur, en une phrase. */
	readonly effect: string;
	/** Module ou composant natif qui remplace le plugin (`null` pour un écart). */
	readonly native: string | null;
	/** Tests unitaires qui couvrent l'équivalent natif. */
	readonly tests: readonly string[];
	/** Issue qui porte l'équivalent natif, ou le constat de l'écart. */
	readonly issue: number;
	/** Action de suivi quand le statut est `gap` (sinon `null`). */
	readonly followUp: string | null;
}

/**
 * Les 15 plugins, dans l'ordre de `config.json` de la référence.
 *
 * Les identifiants `expirementalplaybackwarnings`, `remoteplayer`, `syncplay` et
 * `still-watching` sont ceux du code de la référence, fautes de frappe comprises :
 * les renommer casserait la reconnaissance d'un `config.json` recopié.
 */
export const CLIENT_PLUGIN_COVERAGE: readonly ClientPluginCoverage[] = Object.freeze([
	{
		id: 'playaccessvalidation',
		spec: 'playAccessValidation/plugin',
		kind: 'preplayintercept',
		status: 'native',
		hook: 'intercept() avant la négociation du flux',
		effect: 'refuse la lecture interdite par la politique utilisateur, avec le message de la référence',
		native: 'src/lib/session/play-access.ts + src/lib/playback/PlayAccessDenied.svelte',
		tests: ['play-access.test.ts'],
		issue: 42,
		followUp: null
	},
	{
		id: 'expirementalplaybackwarnings',
		spec: 'experimentalWarnings/plugin',
		kind: 'preplayintercept',
		status: 'gap',
		hook: 'intercept() ; alerte une fois par semaine pour bluray/dvd/iso',
		effect: 'avertit que la lecture native Blu-ray/DVD/ISO n’est pas prise en charge par ce client',
		native: null,
		tests: [],
		issue: 72,
		followUp: 'avertissement hebdomadaire bluray/dvd/iso, à ouvrir si un utilisateur en a besoin'
	},
	{
		id: 'htmlaudioplayer',
		spec: 'htmlAudioPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : canPlayMediaType("Audio"), play()/stop()',
		effect: 'lecture audio (musique, livres audio)',
		native: 'src/lib/playback/audio-player.ts + audio-engine.svelte.ts',
		tests: ['audio-player.test.ts'],
		issue: 38,
		followUp: null
	},
	{
		id: 'htmlvideoplayer',
		spec: 'htmlVideoPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : canPlayMediaType("Video"), play()/stop()/destroy()',
		effect: 'lecture vidéo (direct play, HLS, sous-titres, OSD)',
		native: 'src/lib/playback/VideoPage.svelte + hls.ts + subtitles.ts',
		tests: ['video-page.test.ts', 'playback-hls.test.ts'],
		issue: 37,
		followUp: null
	},
	{
		id: 'photoplayer',
		spec: 'photoPlayer/plugin',
		kind: 'mediaplayer',
		status: 'gap',
		hook: 'MediaPlayer : canPlayMediaType("Photo"), play() → Slideshow',
		effect: 'diaporama de photos depuis une bibliothèque',
		native: null,
		tests: [],
		issue: 72,
		followUp: 'diaporama photo (bibliothèques Photos) non couvert par M2/M3 : issue à ouvrir'
	},
	{
		id: 'comicsplayer',
		spec: 'comicsPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : canPlayItem(comic), play()',
		effect: 'lecteur de BD/CBZ paginé',
		native: 'src/lib/books/PagedReader.svelte + cbz.ts',
		tests: ['books-cbz.test.ts', 'books-comic-document.test.ts'],
		issue: 24,
		followUp: null
	},
	{
		id: 'bookplayer',
		spec: 'bookPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : canPlayItem(book), play()',
		effect: 'lecteur EPUB',
		native: 'src/lib/books/BookReader.svelte + epub.ts',
		tests: ['books-epub.test.ts', 'book-reader-store.test.ts'],
		issue: 24,
		followUp: null
	},
	{
		id: 'youtubeplayer',
		spec: 'youtubePlayer/plugin',
		kind: 'mediaplayer',
		status: 'gap',
		hook: 'MediaPlayer : canPlayUrl(youtube), iframe YouTube',
		effect: 'lecture des bandes-annonces YouTube (source `YouTube` du serveur)',
		native: null,
		tests: [],
		issue: 72,
		followUp: 'bandes-annonces YouTube : issue à ouvrir si la parité des bandes-annonces l’exige'
	},
	{
		id: 'backdropscreensaver',
		spec: 'backdropScreensaver/plugin',
		kind: 'screensaver',
		status: 'native',
		hook: 'Screensaver : show()/hide()',
		effect: 'diaporama de fonds après inactivité',
		native: 'src/lib/playback/screensaver.ts + BackdropScreensaver.svelte',
		tests: ['screensaver.test.ts'],
		issue: 42,
		followUp: null
	},
	{
		id: 'pdfplayer',
		spec: 'pdfPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : canPlayItem(pdf), play()',
		effect: 'lecteur PDF paginé',
		native: 'src/lib/books/PagedReader.svelte + pdf.ts',
		tests: ['books-pdf.test.ts'],
		issue: 24,
		followUp: null
	},
	{
		id: 'logoscreensaver',
		spec: 'logoScreensaver/plugin',
		kind: 'screensaver',
		status: 'native',
		hook: 'Screensaver : show()/hide()',
		effect: 'logo animé après inactivité (variante `logo` de l’écran de veille)',
		native: 'src/lib/playback/Screensaver.svelte (variante logo)',
		tests: ['screensaver.test.ts'],
		issue: 42,
		followUp: null
	},
	{
		id: 'remoteplayer',
		spec: 'sessionPlayer/plugin',
		kind: 'mediaplayer',
		status: 'gap',
		hook: 'MediaPlayer proxy : sendCommand/sendPlayCommand/sendPlayStateCommand',
		effect: 'lire sur un autre appareil et piloter sa session distante',
		native: null,
		tests: ['cast.test.ts'],
		issue: 40,
		followUp:
			'contrôle d’une session Jellyfin distante (protocole Sessions, hors Cast) : issue à ouvrir'
	},
	{
		id: 'chromecast',
		spec: 'chromecastPlayer/plugin',
		kind: 'mediaplayer',
		status: 'native',
		hook: 'MediaPlayer : Cast SDK, PlayNow vers le receiver',
		effect: 'envoyer la lecture à un appareil Google Cast',
		native: 'src/lib/playback/cast.ts + CastMenu.svelte',
		tests: ['cast.test.ts', 'cast-menu.test.ts'],
		issue: 40,
		followUp: null
	},
	{
		id: 'still-watching',
		spec: 'stillWatching/plugin',
		kind: 'preplayintercept',
		status: 'native',
		hook: 'PreplayIntercept sur les épisodes',
		effect: 'dialogue « Continuer à regarder ? » après N épisodes ou une durée',
		native: 'src/lib/playback/still-watching.ts + StillWatchingDialog.svelte',
		tests: ['still-watching.test.ts'],
		issue: 42,
		followUp: null
	},
	{
		id: 'syncplay',
		spec: 'syncPlay/plugin',
		kind: 'syncplay',
		status: 'native',
		hook: 'PluginType.SyncPlay + notifications serveur',
		effect: 'lecture synchronisée en groupe',
		native: 'src/lib/playback/syncplay.ts + syncplay-transport.ts + SyncPlayMenu.svelte',
		tests: ['syncplay.test.ts', 'syncplay-api.test.ts'],
		issue: 41,
		followUp: null
	}
]);

/** Entrées `config.json.plugins` de la référence, dans l'ordre. */
export const REFERENCE_PLUGIN_SPECS: readonly string[] = Object.freeze(
	CLIENT_PLUGIN_COVERAGE.map((plugin) => plugin.spec)
);

/** Un plugin de la table dont l'équivalent natif est réimplémenté et testé. */
export function isNativeCovered(plugin: ClientPluginCoverage): boolean {
	return plugin.status === 'native' && plugin.tests.length > 0;
}

/**
 * Normalise une entrée de plugin en clé comparable.
 *
 * Accepte la forme de `config.json` (`htmlVideoPlayer/plugin`), son extension
 * (`.js`, `.ts`), un chemin relatif (`./syncPlay/plugin`) et l'identifiant nu
 * (`syncplay`). Une entrée vide ou non textuelle rend `null`.
 */
export function pluginSpecKey(spec: unknown): string | null {
	if (typeof spec !== 'string') return null;

	let key = spec.trim().toLowerCase();
	if (key === '') return null;

	key = key.replace(/^\.\//, '').replace(/\.(?:js|ts|mjs|cjs)$/, '');
	key = key.replace(/\/plugin$/, '');
	key = key.replace(/\/+$/, '');

	return key === '' ? null : key;
}

/**
 * Clés connues : le dossier (`htmlvideoplayer`) et l'identifiant nu
 * (`htmlvideoplayer`), donc une entrée `folder/plugin` ou un id brut sont
 * reconnus de la même façon.
 */
const KNOWN_KEYS: ReadonlySet<string> = new Set(
	CLIENT_PLUGIN_COVERAGE.flatMap((plugin) => [
		plugin.id,
		pluginSpecKey(plugin.spec) ?? '',
		(pluginSpecKey(plugin.spec) ?? '').split('/')[0]
	]).filter((key) => key !== '')
);

/** Vrai si l'entrée désigne un des 15 plugins de la référence (donc couverte nativement). */
export function isReferencePlugin(spec: unknown): boolean {
	const key = pluginSpecKey(spec);
	if (key === null) return false;

	// Une entrée `window:…` de la référence est un global, jamais un fichier.
	if (key.startsWith('window:')) return false;

	return KNOWN_KEYS.has(key);
}

export type PluginSpecStatus = 'native' | 'unsupported' | 'invalid';

export interface PluginSpecClassification {
	/** Entrée telle que reçue (chaîne d'origine, sinon rendu de la valeur). */
	readonly spec: string;
	readonly status: PluginSpecStatus;
}

/**
 * Classe une liste d'entrées sans jamais lever : une valeur inconnue ou d'un
 * type inattendu est signalée, pas exécutée. C'est le contrat de dégradation
 * contrôlée de l'ADR-0013.
 */
export function classifyPluginSpecs(specs: unknown): PluginSpecClassification[] {
	if (!Array.isArray(specs)) return [];

	return specs.map((spec) => {
		if (typeof spec !== 'string' || pluginSpecKey(spec) === null) {
			return {
				spec: typeof spec === 'string' ? spec : String(spec),
				status: 'invalid' as const
			};
		}

		return {
			spec,
			status: isReferencePlugin(spec) ? ('native' as const) : ('unsupported' as const)
		};
	});
}
