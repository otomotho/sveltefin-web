# 0018 — Player en WebAssembly : ce qui peut l'être, et pourquoi pas le player

- Statut : accepté
- Date : 2026-12-12
- Issue : #267

## Contexte

Question posée : peut-on réécrire **toute la partie player** en WebAssembly (Rust ou
Go) ?

État vérifié du player (`src/lib/playback`, 16 187 lignes) :

- la vidéo passe par un `<video>` piloté par **Media Source Extensions** : 58
  références à `MediaSource`, `hls.js@1.7.4` pour les flux HLS, décodeurs **natifs**
  du navigateur (donc matériels quand la plateforme le permet) ;
- les sous-titres **ASS/SSA sont déjà en WebAssembly** : `@jellyfin/libass-wasm@4.2.4`
  (libass compilé par Emscripten) tourne dans un worker et rend sur un canvas
  (`libass-worker.ts`) ;
- `negotiation.ts` interroge `POST /Items/{id}/PlaybackInfo` et choisit direct play /
  remux / transcode ; l'audio serveur passe par `/Audio/{id}/universal` ;
- il n'y a **aucun** `VideoDecoder`, `AudioDecoder` ni `SharedArrayBuffer` dans le
  code : rien ne dépend aujourd'hui de WebCodecs ni de l'isolation cross-origin.

## Ce que WASM peut et ne peut pas faire ici

| Capacité | Réalité |
|---|---|
| Accès au DOM | **Non.** Un « player en WASM » impliquerait un rendu canvas : plus de lecteur d'écran, plus de sélection de texte, plus d'IME, plus de focus TV natif. Or la parité et l'accessibilité du repo sont vérifiées **sur le DOM rendu** (`docs/DESIGN.md`, `docs/a11y.md`, tests visuels). |
| Décodage matériel | **Non.** Un décodeur WASM est logiciel par construction. Le `<video>` + MSE délègue à VideoToolbox / D3D / VA-API. Remplacer cela, c'est échanger du silicium contre des cycles CPU. |
| Multiprocessing | Possible (threads WASM) mais exige `SharedArrayBuffer`, donc les en-têtes **COOP/COEP** et l'isolation cross-origin — qui cassent les images distantes et les iframes tierces. |
| Distribution | `.wasm` **n'est pas servi par Jellyfin** : le repo livre déjà libass en `.txt` et l'injecte via `Module.wasmBinary`. Tout nouveau binaire hérite de ce contournement. |

## Mesures (2026-12-12, reproductibles via `qa/wasm/measure.mjs`)

| Élément | Poids | Comparaison |
|---|---|---|
| `@ffmpeg/core` `ffmpeg-core.wasm` | **31 Mo brut**, **9,7 Mo gzip** | 24× le budget de la route vidéo (414 KB gzip) |
| `libav.js` (paquet complet) | **173 Mo** décompressé | non embarquable tel quel ; seules des variantes taillées le sont |
| `@ffmpeg/core-mt` (threads) | 62,7 Mo décompressé | + COOP/COEP |
| `mp4box` (remux, **JS**) | 2,4 Mo décompressé | viable — c'est du JS, pas du WASM |
| `@jellyfin/libass-wasm` | 7,4 Mo décompressé | **déjà embarqué** (sous-titres) |

Budget gzip de référence (`perf/budgets.json`, mesuré le 2026-12-04) : route vidéo
**345 KB** de JS gzip, budget **414 KB**. Le parser d'images du bundle entier tient
aujourd'hui dans ce que pèserait **un vingtième** de ffmpeg-core.

## Compatibilité navigateurs

`WebCodecs` (la seule API qui rendrait un pipeline WASM intéressant, en lui donnant
accès au décodage matériel) :

| Navigateur | Support |
|---|---|
| Chrome / Edge | depuis **94** |
| Firefox | depuis **130** |
| Safari / iOS | **26+** ; 16.4–18.7 = **vidéo seule** (`VideoDecoder`), pas d'audio |

Or l'ADR-0014 (cible navigateurs basse) fixe le plancher à `iOS > 10`,
`Chrome 27`, `Firefox ESR`, `Edge 18`. **Tout pipeline qui exige WebCodecs viole la
cible du projet**, indépendamment de son intérêt technique. C'est le facteur
décisif, et il ne dépend pas de notre code.

## Rust ou Go ?

| Critère | Rust | Go |
|---|---|---|
| Chaîne d'outils WASM | `wasm-bindgen`, `wasm-opt`, SIMD stable, threads | `GOOS=js`, GC et runtime embarqués (~2 Mo même pour un hello world), sémantique de goroutines sur un seul thread |
| Écosystème média | `symphonia` (démux/décodage), `opus`, `rav1e`, bindings FFmpeg | quasi inexistant ; on écrit des bindings à la main |
| Taille | maîtrisable (`wasm-opt -Oz`, `panic=abort`) | TinyGo réduit fortement, mais casse une partie de la bibliothèque standard |
| Verdict | **Le seul choix défendable** pour du média | acceptable pour de la glue, pas pour un décodeur |

Si un jour du WASM est ajouté, ce sera **Rust**, et pour une fonction précise — pas un
runtime Go embarqué pour « faire moderne ».

## Décision

1. **Non** à un player réécrit en WASM. L'interface reste DOM/Svelte et le décodage
   reste au navigateur via MSE : c'est ce qui préserve l'accessibilité, la parité
   mesurée et le décodage matériel.
2. **Oui** à trois extensions ciblées, chacune justifiée par une mesure :
   - **sous-titres ASS en WASM** — déjà en place, ne pas y toucher ;
   - **remux client MKV → fMP4** avec `mp4box` (**JS**, 2,4 Mo), pour éviter un
     transcode vidéo quand **seul le conteneur** bloque ;
   - **décodage audio exotique en WASM** (DTS, TrueHD) **seulement** si le serveur ne
     peut pas le fournir et si le remux ne suffit pas.
3. Le levier principal n'est pas le client : c'est la **négociation serveur**
   (`negotiation.ts`) et le transcodage NVENC côté serveur. Un client qui transcode en
   WASM refait moins bien le travail que le serveur ne fait déjà.

## Critères de réouverture

Rouvrir cet ADR si, et seulement si, une mesure le justifie :

- part des sessions dont **le seul** motif de transcode est le conteneur ou l'audio,
  extraite de `reporting.ts` — si elle dépasse quelques pour cent, le remux JS devient
  rentable ;
- ADR-0014 relevé au-dessus de Chrome 94 / Firefox 130 / Safari 26 : WebCodecs
  redevient envisageable, mais toujours sans rendu DOM ;
- budget bundle relevé d'un ordre de grandeur : aujourd'hui, 9,7 Mo gzip n'est pas
  négociable.

## Conséquences

- Aucun octet ajouté au bundle, budget CI inchangé.
- Le binaire WASM existant (libass) reste livré en `.txt` : contrainte Jellyfin connue.
- Prochaine étape utile : mesurer la part de transcodes « conteneur/audio seulement »
  avant d'écrire la moindre ligne de Rust.
