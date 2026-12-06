# Matrice d'appareils et de navigateurs (#79)

Preuve de parité **là où elle casse le plus** : trois moteurs de rendu
(Chromium, Firefox, WebKit) × trois layouts (desktop, mobile, TV) × onze
parcours critiques. La suite e2e bloquante reste Chromium seul ; cette matrice
tourne en CI nocturne et à la demande, sans être un check requis de PR.

Dernière exécution : **2026-12-05**.

| | |
|---|---|
| Playwright | 1.65.2 (image `mcr.microsoft.com/playwright:v1.65.2-noble`, épinglée par digest) |
| Chromium | build Playwright local (macOS arm64) |
| Firefox | 159.0 (Playwright `firefox-1572`, Linux amd64) |
| WebKit | 27.2 (Playwright `webkit-2388`, Linux amd64) |
| CI | workflow `Matrix`, run `47474299888` : **66/66** (Firefox 33, WebKit 33) |
| Local | `--project=chromium --project=webkit` : **66/66** |

## Statut par couple

`✅` = le parcours passe et **prouve son effet** (par exemple `currentTime`
avance pour une lecture). Aucun test n'est désactivé : un écart de moteur est
soit neutralisé par une option de projet documentée, soit annoté `limitation`
et vérifié par l'état dégradé visible (erreur de lecture).

| Moteur | Layout | login | accueil | grille | détail | vidéo directe | HLS | audio | OSD | file | paroles | réglages |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Chromium | desktop 1440×900 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Chromium | mobile 390×844 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Chromium | TV 1920×1080 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Firefox | desktop 1440×900 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Firefox | mobile 390×844 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Firefox | TV 1920×1080 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebKit | desktop 1440×900 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebKit | mobile 390×844 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| WebKit | TV 1920×1080 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

Détail des parcours :

| Parcours | Preuve |
|---|---|
| login | formulaire rempli, `POST /Users/AuthenticateByName`, redirection `#/home` et accueil peuplé |
| accueil peuplé | aucune section `error`, sections terminées, cartes visibles |
| grille | `#/movies`, première carte → `#/details?id=…` du film de fixtures |
| détail | titre, résumé, lien de lecture visibles |
| vidéo directe | flux `/Videos/{id}/stream.mp4`, `readyState ≥ 2`, `currentTime > 0,3 s` |
| HLS | `master.m3u8` + segments, `currentTime > 0,3 s` (hls.js/MSE ou HLS natif) |
| audio | flux `/Audio/{id}/universal`, moteur `playing`, index 0, temps qui avance |
| OSD | contrôles visibles, masquage automatique après 3 s, retour au mouvement |
| file | trois éléments restaurés, un seul marqueur « En cours » |
| paroles | une seule ligne `aria-current`, celle de la position courante |
| réglages | menu des préférences et lien vers l'affichage |

## Options de moteur et pourquoi

Dans `playwright.matrix.config.ts` :

| Moteur | Option | Raison |
|---|---|---|
| Chromium | `--autoplay-policy=no-user-gesture-required` | le lecteur est monté après une navigation SPA, hors de la fenêtre du geste ; même réglage que la suite e2e existante |
| Firefox | `media.autoplay.default=0`, `media.autoplay.blocking_policy=0`, `media.autoplay.block-webaudio=false` | équivalent Gecko : sans ça, `play()` est refusé et le test ne mesurerait que la politique d'autoplay |
| WebKit | aucune préférence | WebKit n'expose pas de réglage Playwright ; le helper clique réellement sur l'OSD quand le média est en pause, geste utilisateur attendu |

**Portée obligatoire : projet, jamais `use` racine.** Playwright transmet les `args`
de lancement à **tous** les moteurs : un drapeau Chromium posé au niveau racine part
aussi vers WebKit, qui refuse de démarrer
(`Cannot parse arguments: Unknown option --autoplay-policy=…`) et fait échouer les
33 cas. C'est le piège qui a rendu la matrice WebKit rouge le 2026-12-06 ;
`tests/unit/playwright-launch-options.test.ts` le fige.

Le helper met aussi les médias en sourdine **dès leur insertion** dans le DOM.
Ce n'est pas un comportement de l'application : les runners sans périphérique
audio (macOS headless, conteneur CI) gèlent l'horloge d'un média sonore
(vidéo bloquée vers 0,02 s, transcode HLS vers 0,18 s). Muté, le média avance,
donc le test mesure le décodage et la progression. Sur macOS headless, WebKit
ne fait avancer **aucun** média audio-only même muet : le helper annote alors
une limite (voir plus bas) ; sur le runner Linux de la CI, l'audio avance
réellement et le test est vert sans annotation.

## Écarts trouvés et corrigés

1. **WebKit/Safari VOD prenait hls.js au lieu du HLS natif.**
   `shouldUseHlsJs` choisit le HLS natif pour Safari quand la source porte sa
   durée (`RunTimeTicks`). La fixture `TRANSCODE_SOURCE` de `tests/e2e/video.ts`
   ne la portait pas, alors qu'une réponse Jellyfin réelle l'inclut toujours
   (`MediaSources[].RunTimeTicks`). Conséquence mesurée : WebKit ouvrait un
   `MediaSource` MSE avec hls.js et restait figé à 0,18 s. La fixture porte
   désormais `RunTimeTicks: 30_000_000` ; WebKit utilise le HLS natif (URL
   `master.m3u8`) et progresse. Chromium et Firefox gardent hls.js, comme la
   référence. Aucun code applicatif n'a été modifié : c'était un trou de
   fixture, pas un comportement de production.
2. **Firefox refusait de démarrer dans le conteneur Playwright.**
   Le conteneur tourne en root avec `HOME=/github/home` (possédé par
   `pwuser`), d'où `Firefox is unable to launch if the $HOME folder isn't owned
   by the current user`. Workaround officiel Playwright : `HOME=/root` sur
   l'étape de test. WebKit/Chromium n'en dépendent pas.
3. **Course d'autoplay et d'horloge audio.** Réglée par les options de moteur
   ci-dessus et la sourdine à la création. Aucun test n'est désactivé.

Aucun autre écart applicatif n'a été constaté : les onze parcours passent sur
les trois moteurs, y compris en 390×844 et en `layout-tv` forcé à 1920×1080.

## Limites connues (non couvertes, avec la raison)

Ces points **ne sont pas prouvés** par la matrice et ne doivent pas être
revendiqués comme couverts.

- **iOS Safari réel** : aucun appareil ni ferme d'appareils dans le dépôt.
  Playwright WebKit est un WebKit de bureau Linux, pas Safari iOS ; la lecture
  native HLS, le PiP, le plein écran et les sous-titres y diffèrent. Le seul
  HLS testé est un HLS natif de bureau.
- **Android Chrome réel** : le layout 390×844 est un viewport, pas un appareil
  Android. Le cast, l'orientation et la reprise après mise en arrière-plan
  d'Android ne sont pas exercés.
- **Cast matériel (Chromecast)** : nécessite un récepteur physique ; les tests
  de cast existants simulent le SDK. Aucune matrice de récepteur.
- **TV matérielle (Tizen, webOS, Android TV)** : le layout TV est forcé par
  `?layout=tv` dans un navigateur de bureau, à 1920×1080. La navigation
  spatiale est testée au clavier, pas avec une télécommande ni un focus TV réel.
- **PiP** : le bouton est présent dans l'OSD et vérifié ; l'entrée/sortie PiP
  n'est exercée que sous Chromium (`video-osd.e2e.ts`). Firefox et WebKit
  headless n'exposent pas une implémentation fiable, donc non revendiqué.
- **Sortie audio réelle** : les médias sont mutés dans le harnais ; aucun test
  n'écoute le son. Le décodage et la timeline sont prouvés, pas la carte son.
- **Codecs directs au-delà de H.264/AAC** : la matrice utilise un MP4 H.264/AAC
  et un HLS MPEG-TS H.264/AAC. Pas de lecture directe HEVC/AV1 ni de sous-titres
  PGS/ASS sur les trois moteurs (couverts séparément, Chromium seul).
- **Live TV / HLS sans durée** : la matrice ne joue que des VOD. Le direct suit
  un autre chemin (`shouldUseHlsJs` garde hls.js sur Safari quand la durée est
  absente) et n'est pas couvert ici.
- **macOS headless** : WebKit n'y fait pas avancer un média audio-only ; c'est
  une limite du harnais local, pas du produit, et la CI Linux la lève. Le run
  local annote `limitation`, la CI ne l'annote pas.

## Exécuter la matrice

```sh
export PATH="$HOME/.bun/bin:$PATH"
bun run test:matrix                          # Chromium + Firefox + WebKit
bun run test:matrix --project=firefox        # un moteur
bun run test:matrix --project=webkit --grep="layout tv"   # un layout
```

Rapports : `matrix-report/results.json` (JSON Playwright),
`matrix-report/html/index.html` et un tableau Markdown via
`node scripts/matrix-report.mjs`. En CI, le même tableau est publié dans le
résumé du workflow et le dossier `matrix-report/` est un artefact.

Le workflow `.github/workflows/matrix.yml` tourne chaque nuit à 03:17 UTC,
à la demande (`workflow_dispatch`), et sur une PR qui ne touche que la matrice.
Il n'est **pas** requis dans la protection de branche.
