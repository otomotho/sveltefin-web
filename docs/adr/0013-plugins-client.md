# ADR-0013 — Plugins client : réimplémentation native et divergence assumée sur `pluginManager`

- **Statut** : accepté
- **Date** : 2026-12-04
- **Contexte** : issue #72 (M7), bloquée par #37 ; périmètre des plugins serveur #60 (M6)
- **Référence** : `jellyfin-web@6d967b1`, `src/components/pluginManager.js`,
  `src/plugins/*/plugin.{js,ts}`, `src/config.json` (`plugins`)

## Contexte

Le client de la référence charge **15 modules internes** au démarrage. Ce ne sont pas des
plugins tiers : ce sont des briques du client, livrées avec le bundle, déclarées en dur dans
`config.json.plugins` puis importées dynamiquement par `pluginManager.loadPlugin()`
(`src/index.ts:162-190`).

Trois faits mesurés sur la référence :

1. **Il n'existe aucune API de plugin client tierce documentée.** Pas de README, pas de
   types publiés, pas de versionnage de contrat. `pluginManager` est une classe interne
   (`src/components/pluginManager.js`, 150 lignes) qui instancie des classes recevant
   `{ events, loading, appSettings, playbackManager, globalize, appHost, appRouter,
   inputManager, toast, confirm, dashboard, ServerConnections }` — c'est-à-dire les
   singletons internes du client.
2. **Quatre points d'extension seulement** (`src/constants/pluginType.ts`) : `mediaplayer`,
   `preplayintercept`, `screensaver`, `syncplay`. Aucun hook générique : les plugins lisent
   et manipulent le DOM de la référence et `playbackManager` directement.
3. **Le seul chemin d'injection externe est `window.NativeShell.getPlugins()`**
   (`src/index.ts:177-179`), réservé aux shells natifs (Android, etc.), qui doit encore
   fournir une classe respectant le contrat interne ci-dessus. `config.json.plugins` accepte
   aussi un global `window` (`pluginSpec in window`), mais c'est une facilité de build, pas
   un contrat.

La référence charge la liste telle quelle et **n'isole pas les échecs** : un `Promise.all`
sur les `loadPlugin()` est enveloppé d'un `console.warn`, les modules déjà enregistrés
restent chargés, les suivants s'arrêtent. Une entrée inconnue produit donc un
avertissement et un chargement partiel.

## Décision

**Diverger en le documentant.** Nous réimplémentons nativement chaque brique **utile** et
nous n'implémentons **pas** le mécanisme :

- pas de `pluginManager`, pas de `registerPlugin`, pas de `PluginType` à l'exécution ;
- `config.json.plugins` n'est **pas** chargé (notre `static/config.json` porte `"plugins": []`) ;
- `window.NativeShell.getPlugins()` n'est **pas** consommé ; aucun global `window` n'est
  importé ni exécuté ;
- les lecteurs, intercepteurs, écrans de veille et SyncPlay sont des modules Svelte
  ordinaires, testés unitairement et branchés par le routeur / la page vidéo.

Critère du projet : **parité utile, pas parité de mécanisme**. Ce que l'utilisateur voit
(lecture, cast, SyncPlay, écrans de veille, « toujours là ? », refus parental, lecteurs
livres) est conservé. Le mécanisme qui n'a aucun consommateur tiers n'est pas reproduit.

### Ce qui ne marchera pas, et pourquoi

| Attendu d'un plugin client de la référence | Chez nous | Raison |
| --- | --- | --- |
| Charger un module listé dans `config.json.plugins` | Non ; entrée signalée en console | Pas de chargeur de modules ; un module tiers dépend de `playbackManager` et du DOM de la référence |
| `pluginManager.loadPlugin()`, `ofType()`, `firstOfType()` | Absents | API interne non documentée, non versionnée |
| `Events.trigger(pluginManager, 'registered', …)` | Absent | Les plugins natifs sont des imports statiques du routeur |
| Un shell natif qui injecte ses plugins via `NativeShell.getPlugins()` | Non ; entrée signalée | Même contrat interne (`play()`/`intercept()` sur `playbackManager`) |
| Un `config.json` avec une entrée inconnue casse le boot | **Non** : boot normal, un message clair (testé) | Sonde isolée, jamais d'`await` bloquant, aucune exception propagée |
| Scripts injectés dans `index.html` par un plugin serveur (style *File Transformation* / *Intro Skipper*) | Non supporté | Ils ciblent le DOM et les singletons de la référence ; notre markup diffère. Hors périmètre, à traiter comme une divergence si un besoin réel apparaît |

### Plugins serveur : périmètre couvert ailleurs

Les **plugins serveur** (catalogue `GET /Plugins`, activation, versions) sont couverts par
#60/M6. Leurs pages de configuration HTML servies par le serveur
(`/web/configurationpage?name=…`) restent affichées **en iframe de même origine**, jamais
réimplémentées (`src/lib/dashboard/plugins/PluginConfigurationPage.svelte`, sonde
`probeServerPage`). Ce périmètre est donc intact : nous ne chargeons pas de JS de plugin
client, mais nous exécutons bien les pages que le serveur sert, dans leur propre contexte.

## Couverture des 15 plugins (15/15)

Source de vérité à l'exécution : `src/lib/client-plugins/coverage.ts`
(`CLIENT_PLUGIN_COVERAGE`). Le test `tests/unit/client-plugins-coverage.test.ts` vérifie
que la table couvre les 15 identifiants et les 15 entrées de `parity/plugins.json`, que
chaque équivalent natif pointe vers un test existant, et que chaque écart porte une suite.

| # | Plugin (`id`) | Entrée `config.json` | Type | Équivalent natif | Test | Issue |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `playaccessvalidation` | `playAccessValidation/plugin` | preplayintercept | `lib/session/play-access.ts`, `Playback/PlayAccessDenied.svelte` | `play-access.test.ts` | #42 |
| 2 | `expirementalplaybackwarnings` | `experimentalWarnings/plugin` | preplayintercept | **écart** : alerte hebdo bluray/dvd/iso | — | #72 (suivi à ouvrir) |
| 3 | `htmlaudioplayer` | `htmlAudioPlayer/plugin` | mediaplayer | `lib/playback/audio-player.ts`, `audio-engine.svelte.ts` | `audio-player.test.ts` | #38 |
| 4 | `htmlvideoplayer` | `htmlVideoPlayer/plugin` | mediaplayer | `lib/playback/VideoPage.svelte`, `hls.ts`, `subtitles.ts` | `video-page.test.ts`, `playback-hls.test.ts` | #37 |
| 5 | `photoplayer` | `photoPlayer/plugin` | mediaplayer | **écart** : diaporama photos | — | #72 (suivi à ouvrir) |
| 6 | `comicsplayer` | `comicsPlayer/plugin` | mediaplayer | `lib/books/PagedReader.svelte`, `cbz.ts` | `books-cbz.test.ts`, `books-comic-document.test.ts` | #24 |
| 7 | `bookplayer` | `bookPlayer/plugin` | mediaplayer | `lib/books/BookReader.svelte`, `epub.ts` | `books-epub.test.ts`, `book-reader-store.test.ts` | #24 |
| 8 | `youtubeplayer` | `youtubePlayer/plugin` | mediaplayer | **écart** : bandes-annonces YouTube | — | #72 (suivi à ouvrir) |
| 9 | `backdropscreensaver` | `backdropScreensaver/plugin` | screensaver | `lib/playback/screensaver.ts`, `BackdropScreensaver.svelte` | `screensaver.test.ts` | #42 |
| 10 | `pdfplayer` | `pdfPlayer/plugin` | mediaplayer | `lib/books/PagedReader.svelte`, `pdf.ts` | `books-pdf.test.ts` | #24 |
| 11 | `logoscreensaver` | `logoScreensaver/plugin` | screensaver | `lib/playback/Screensaver.svelte` (variante logo) | `screensaver.test.ts` | #42 |
| 12 | `remoteplayer` | `sessionPlayer/plugin` | mediaplayer | **écart** : protocole Sessions (Cast couvert par #40) | `cast.test.ts` | #40 (suivi à ouvrir) |
| 13 | `chromecast` | `chromecastPlayer/plugin` | mediaplayer | `lib/playback/cast.ts`, `CastMenu.svelte` | `cast.test.ts`, `cast-menu.test.ts` | #40 |
| 14 | `still-watching` | `stillWatching/plugin` | preplayintercept | `lib/playback/still-watching.ts`, `StillWatchingDialog.svelte` | `still-watching.test.ts` | #42 |
| 15 | `syncplay` | `syncPlay/plugin` | syncplay | `lib/playback/syncplay.ts`, `syncplay-transport.ts`, `SyncPlayMenu.svelte` | `syncplay.test.ts`, `syncplay-api.test.ts` | #41 |

Écarts assumés au 2026-12-04 (4) :

- **photoPlayer** : les bibliothèques Photos n'ont pas de diaporama natif ;
- **youtubePlayer** : les bandes-annonces servies comme URL YouTube ne sont pas lues ;
- **sessionPlayer** : le contrôle d'une session Jellyfin distante (hors Cast) n'existe pas ;
- **experimentalWarnings** : l'avertissement Blu-ray/DVD/ISO (une fois par semaine) est
  absent — sans effet pour un client navigateur qui ne prétend pas lire ces disques.

Chacun est listé dans la table avec un suivi ; aucun n'est masqué par un « non supporté »
générique.

## Conséquences

- **Diagnostic de démarrage** (`src/lib/client-plugins/report.ts`) : importé
  dynamiquement après le montage du layout (hors bundle initial). Il lit
  `config.json.plugins` et `window.NativeShell.getPlugins()`, classe les entrées et émet
  **un seul** `console.warn` pour les entrées inconnues ou invalides. Il ne lève jamais,
  ne bloque pas le premier rendu et n'exécute aucun module. **Coût mesuré** (2026-12-04,
  même machine, `bun run build`) : JS initial **150 828 → 150 916 octets gzip (+88)**,
  chunk du diagnostic **2 797 octets gzip** absent de `build/index.html` (chargé seulement
  après le montage). Budget CI : 177 264 octets — large marge.
- **`config.json` inconnu ne casse pas le boot** : testé
  (`tests/unit/client-plugins-report.test.ts`), y compris avec un plugin factice injecté
  via `NativeShell` dont on vérifie qu'il **n'est pas appelé**, et avec un `config.json`
  qui jette.
- **Aucun plugin natif sans test** : la table refuse une ligne `native` dont un fichier de
  test listé n'existe pas (test de couverture).
- **Coût de maintenance** : ajouter un plugin de la référence = ajouter une ligne à la
  table et son test. Si un vrai besoin tiers apparaît, il faudra rouvrir cet ADR (nouvelle
  décision) plutôt que réintroduire `registerPlugin` en silence.

## Marche à suivre si un plugin tiers réel apparaît

1. Vérifier qu'il existe un besoin utilisateur concret (pas une parité de mécanisme).
2. Préférer un module natif Svelte branché sur nos APIs internes (`#lib/playback`,
   `#lib/session`), avec test unitaire — pas un chargeur de code arbitraire.
3. Si un chargement dynamique est réellement nécessaire : documentation du contrat,
   validation de forme, isolation des erreurs par plugin, budget bundle mesuré, et
   révision de cet ADR.
