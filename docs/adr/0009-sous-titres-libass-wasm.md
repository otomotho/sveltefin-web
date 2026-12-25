# ADR-0009 — Sous-titres : texte custom et ASS via `@jellyfin/libass-wasm`

- **Statut** : accepté
- **Date** : 2026-12-03
- **Portée** : issue 34 (sous-titres SRT/VTT/ASS, externes, décalage, taille). Ajoute
  une dépendance : `@jellyfin/libass-wasm` 4.2.4.

## Contexte

La référence `jellyfin-web@6d967b1` gère trois familles de sous-titres :

1. **texte** (SRT, VTT, `subrip`, `mov_text`…) : elle télécharge le flux converti en
   WebVTT (ou le `TrackEvents` JSON) et affiche soit un `<track>` natif, soit un élément
   custom (`src/plugins/htmlVideoPlayer/plugin.js`, `renderTracksEvents` /
   `renderSubtitlesWithCustomElement`). Le choix dépend de `subtitleStyling` et des
   navigateurs : Firefox et Safari passent **toujours** en custom parce que le style des
   cues natifs y est peu fiable ;
2. **ASS/SSA** : `renderSsaAss` importe dynamiquement `@jellyfin/libass-wasm` et
   l'instancie avec les polices de `MediaAttachments`, les styles d'origine et un
   `timeOffset` ;
3. **image** (PGS, DVDSUB, VobSub) : la référence 6d967b1 les rend avec `libbitsub`
   quand `subtitlerenderpgs` est vrai ; sinon elle laisse le serveur les incruster
   (`DeliveryMethod: Encode`, donc transcode).

Le cahier des charges de l'issue 34 demande le texte, l'ASS stylé, les sous-titres
externes (`DeliveryUrl`), un décalage et une taille persistés, **sans jamais bloquer la
lecture** si un rendu échoue. PGS/DVDSUB doivent garder le comportement de la référence
(incrustation/transcode) et **ne pas** être rendus en JavaScript.

## Décision

### 1. Texte : rendu custom, pas de `<track>` natif

`src/lib/playback/SubtitleOverlay.svelte` affiche le cue actif dans un `div`
positionné au-dessus de la vidéo. Les cues sont parsés depuis le WebVTT renvoyé par
`DeliveryUrl` (`Stream.vtt` pour un sous-titre intégré, `.srt`/`.vtt` tel quel pour un
fichier externe) par `parseSubtitleCues` (`src/lib/playback/subtitles.ts`).

Pourquoi pas `<track>` : la référence bascule déjà en custom sur Firefox et Safari, et
les tailles/positions/ombres de `subtitleappearancehelper.js` ne s'appliquent pas de
façon homogène aux cues natifs. Un seul chemin de rendu garantit la même apparence sur
les trois navigateurs, un décalage exact au dixième de seconde et un test unitaire du
texte affiché.

Les styles reprennent `subtitleappearancehelper.js` : tailles (`smaller` → `.8em`,
`large` → `1.72em`, défaut `1.36em`), graisse, ombre, couleur, fond, police et position
verticale (`verticalPosition` en lignes, marge basse ou haute de 1,35 em par ligne). Les
couleurs/ombres sont des **valeurs de préférence**, pas des tokens de thème : elles sont
recopiées telles quelles dans le style inline, comme la référence. Les ombres utilisent
les couleurs nommées `white`/`black` (équivalent visuel) pour ne pas mettre de couleur en
dur dans `src/` (garde `theme-catalog`).

### 2. ASS/SSA : `@jellyfin/libass-wasm` 4.2.4

Même paquet et même version que la référence (`package.json` de `jellyfin-web@6d967b1`).
`src/lib/playback/ass.ts` :

- importe le module en **dynamique** (`import('@jellyfin/libass-wasm')`) : Vite en fait un
  chunk séparé, téléchargé seulement à la première piste ASS ;
- construit les options de `renderSsaAss` : `renderMode: 'wasm-blend'`,
  `libassMemoryLimit: 40`, `libassGlyphLimit: 40`, `prescaleFactor: 0.8`,
  `prescaleHeightLimit: 1080`, `maxRenderHeight: 2160`, `resizeVariation: 0.2`,
  `renderAhead: 90`, `targetFps` = `ReferenceFrameRate` de la piste vidéo (24 par défaut) ;
- passe `subContent` (les octets ASS exactement téléchargés), `fonts` (polices de
  `MediaAttachments` filtrées sur les MIME de la référence, plus `default.woff2` en
  repli) et `timeOffset` ;
- expose `setTimeOffset` pour le décalage à chaud et `dispose` à chaque changement de
  piste/démontage.

Le worker, son wasm et `default.woff2` sont copiés dans `build/libass/` par un plugin
Vite (`libassStaticAssets` / `libassDevAssets`), comme `pdfjs` dans l'ADR-0007. Le
`COPYRIGHT` du paquet est distribué avec les binaires.

**Ils sont servis en `.txt`**, pas sous leur extension d'origine : quand le build remplace
le client de Jellyfin (`JELLYFIN_WEB_DIR=/web`), le serveur ne sert pas `.wasm` (et
selon la version `.woff2`) depuis `/web` — mesuré par la porte `qa/dropin/run.sh`. Le
composant crée un wrapper de worker (`src/lib/playback/libass-worker.ts`) qui télécharge
le texte du worker et le wasm `.txt`, fournit le binaire à Emscripten via
`Module.wasmBinary` (donc aucun `fetch` relatif à l'URL du worker), puis `importScripts`
le worker depuis un blob JavaScript. Les messages `worker-init` reçus pendant le
téléchargement sont mis en file et rejoués après l'import, sinon le worker perd son
initialisation. Les assets `.txt` répondent 200 en `text/plain` dans Jellyfin comme dans
Ferrofin, et restent servis tels quels par le serveur statique local.

libass insère son conteneur de canvas **après** la vidéo dans le DOM ; le composant force
`position: absolute; inset: 0` sur `.libassjs-canvas-parent` (surcharge `!important` du
style inline posé au resize) pour qu'il se superpose à la vidéo au lieu d'atterrir à sa
droite dans le conteneur flex.
`fallbackFont` pointe explicitement sur `libass/default.woff2` pour ne pas dépendre de la
racine du site.

**Repli** : si l'import, le worker ou le wasm échoue, `createAssRenderer` ne lève pas ;
il rend `fallbackCues`, la conversion texte des dialogues ASS (`parseAssCues`). L'overlay
affiche alors le texte sans style avec un message discret. La lecture n'est jamais
interrompue.

### 3. PGS : rendu client via `libbitsub`, le serveur n'incruste plus

`VideoPage` construit le `DeviceProfile` avec
`renderPgsSubtitles: prefs.subtitleRenderPgs` (activé par défaut) et annonce
`pgssub` en `External` (pas `vobsub` : ce format reste incrusté par le
serveur). Le serveur choisit donc `External` pour une piste PGS et peut livrer
la vidéo sans la réencoder. Sans cela, le serveur incrustait le sous-titre
forcé PGS dans une vidéo 4K AV1 HDR10 : sur un nœud sans décodage AV1
matériel, ffmpeg tombait à ~0,4–0,5× la vitesse réelle et le navigateur
bufferisait en permanence (constaté sur Dune : Deuxième partie, 2026-12-25).

`src/lib/playback/bitmap-subtitles.ts` importe dynamiquement `libbitsub`
(1.13.0, même paquet que la référence) et instancie `PgsRenderer` avec
`subUrl`, `timeOffset`, `streamingLoad`, `rangeRequests`, le mode d'aspect de
l'apparence (`aspectMode`) et l'overlay canvas par-dessus la vidéo. Le wasm
(163 Kio) est inliné en data URL par un plugin Vite (`libbitsubInlineWasm`) et
le glue est livré en `.txt` (`libbitsub/libbitsub.js.txt`) : un fichier `.wasm`
ou `.js` tiers dans `build/` ne passe pas la porte drop-in (Jellyfin ne sert
pas `.wasm` depuis `/web`, et le glue contient une chaîne `./libbitsub_bg.js`
qui ressemble à un asset de l'app). Le chunk reste dynamique, chargé uniquement
à la première piste PGS ; le bundle initial ne bouge pas. Un échec de
chargement affiche l'erreur de rendu sans bloquer la lecture.

Les autres formats image (DVDSUB, VobSub) restent listés avec la mention
« incrustés par le serveur » et ne sont pas rendus en JavaScript. Si
`subtitleBurnIn` vaut `all` ou `onlyimageformats`, le profil n'annonce pas
`pgssub` et le serveur incruste comme avant.

### 4. Sélection et persistance

- La piste par défaut est calculée par `selectSubtitleIndex` à partir de `SubtitleMode`
  et `SubtitleLanguagePreference` (préférences de l'issue 18) : `None` → `-1`,
  `OnlyForced` → piste forcée de la langue, `Always` → langue préférée sinon première
  piste, `Smart` → seulement si la langue audio diffère, `Default`/vide → index serveur.
  Les codes ISO 639-1 et 639-2 sont normalisés (`fr`/`fre`).
- L'index est envoyé dans `PlaybackInfo` (`SubtitleStreamIndex`) avant la négociation. La
  bascule à chaud remplace seulement les cues (ou l'instance libass) : l'élément média et
  la lecture ne sont pas remontés.
- **Taille** : `localplayersubtitleappearance3.textSize`, la clé exacte de la référence.
- **Décalage** : la référence ne le persiste pas (slider remis à 0 à chaque lecture).
  L'issue exige une persistance par utilisateur : nous ajoutons
  `<userId>-subtitleoffset`, pas de 0,5 s, borné à ±60 s, arrondi à 0,1 s. C'est une
  extension assumée, dans le namespace utilisateur de la référence.

### 5. URLs et sécurité

`resolveSubtitleUrl` résout un `DeliveryUrl` relatif contre l'origine Jellyfin et ajoute
`ApiKey` seulement s'il n'est pas déjà présent. Une URL **absolue** (sous-titre externe,
`IsExternalUrl`) est utilisée telle quelle et **ne reçoit jamais le jeton** : sinon
`X-Emby-Token`/`ApiKey` fuiterait vers l'hébergeur de sous-titres. Le téléchargement passe
par `src/lib/api/text.ts`, seul module autorisé à faire du HTTP direct hors client JSON.

## Conséquences

- Bundle initial inchangé : libass et son worker sont des assets/chunk séparés, chargés à
  la première piste ASS. `default.woff2` (~146 Kio) n'est demandé qu'à ce moment-là.
- Un ASS lourd est envoyé en entier à libass (`subContent`) au lieu du streaming par
  ranges de la référence. C'est plus simple et évite les subtilités de `Accept-Ranges` ;
  les fichiers ASS de la médiathèque restent petits. Si un cas réel posait problème, on
  pourrait passer à `subUrl` + `streamingLoad` sans changer l'interface.
- Les sous-titres texte ne sont pas rendus si le serveur ne sait pas convertir en VTT et
  que le `DeliveryUrl` n'est pas un `.srt`/`.vtt` exploitable : l'overlay affiche
  l'erreur discrète et la lecture continue.
- Un chunk `libbitsub` séparé (glue + wasm inliné) n'est chargé qu'à la première
  piste PGS ; le bundle initial reste inchangé.
- Tests : `tests/unit/playback-subtitles.test.ts` (parsing SRT/VTT/ASS, sélection,
  apparence, décalage), `playback-ass.test.ts` (options libass, repli),
  `playback-subtitle-overlay.test.ts` (texte affiché, bascule à chaud, désactivation,
  échec réseau, PGS via libbitsub, PGS incrusté jamais rendu, persistance).

## Alternatives écartées

- **`<track>` natif seul** : apparence incohérente, décalage imprécis, et la référence
  elle-même l'abandonne sur Firefox/Safari.
- **`libjass`** : projet abandonné, pas de styles ASS modernes ni de polices embarquées.
- **Rendu PGS sans wasm** : un parseur PGS en JavaScript pur devrait décoder le
  RLE et composer des images à chaque cue ; `libbitsub` fait déjà ce travail en
  wasm et c'est le choix de la référence. VobSub reste hors périmètre.
