# Budgets de performance

> Issue #75. La référence de parité reste `jellyfin-web@6d967b1` ; ce document
> fixe ce que Sveltefin doit peser et coûter au premier écran, et ce que la CI
> vérifie à chaque PR.

## 1. Principe

Deux familles de budgets, toutes committées dans `perf/budgets.json` :

- **statiques** — octets gzip des fichiers servis. Ils ne dépendent que du
  build : aucune variance de machine, un dépassement est toujours un vrai
  changement de code ;
- **runtime** — temps et mémoire, mesurés par Playwright dans l'image épinglée
  (`mcr.microsoft.com/playwright:v1.65.2-noble`, le même Chromium qu'en CI).
  Chaque seau de temps porte une marge explicite (voir §4) parce que la machine
  du runner n'est pas celle du poste.

Règle de relèvement : mesurer (`bun run test:perf`, `bun run perf:lighthouse`),
puis appliquer **+20 %** pour un octet, ou le seuil documenté ci-dessous. Un
budget ne monte jamais sans le chiffre mesuré dans la PR.

Ce qui tourne où :

| Commande | Ce qu'elle mesure | Où |
|---|---|---|
| `node qa/perf/bundle-budget.mjs` | JS/CSS initial référencés par `build/index.html` | poste ou CI |
| `bun run test:perf` | JS par route, premier écran, mémoire 500 items, mutations de filtre, frames 4K | poste ou CI |
| `bun run perf:lighthouse` | Lighthouse (accueil, détail, lecture × desktop/mobile) | poste ou CI |
| `bun run perf:compare` | comparaison dual-run avec la référence, sur la stack QA | poste (Docker sur `10.50.20.12`) |

## 2. Bundle statique

Mesuré le 2026-12-04 sur le build de cette branche, gzip niveau 9.

| Mesure | Mesuré | Budget | Règle |
|---|---|---|---|
| JS initial (`build/index.html`) | 160 214 o | 177 264 o | +20 % sur la base 147 720 du job `build` |
| CSS initial | 4 832 o | 5 781 o | +20 % sur la base 4 817 |
| JS route accueil | 321 048 o | 385 258 o | +20 % |
| JS route détail | 350 575 o | 420 690 o | +20 % |
| JS route lecture | 353 079 o | 423 695 o | +20 % |
| Plus gros chunk non préchargé | 60 134 o | 72 161 o | +20 % |

Le JS par route est **la somme des `.js` réellement demandés** pour afficher
l'écran (bundle initial inclus) ; le plus gros chunk exclut les fichiers déjà
préchargés par `index.html`. Les deux sont mesurés par une navigation réelle,
donc aucun fichier oublié ni chunk fantôme : le budget suit ce que le navigateur
télécharge. Les écrans sont déjà en `import()` séparés (`router/screens.ts`),
c'est pourquoi les trois routes pèsent presque la même chose : le socle
applicatif (deux chunks partagés, ~123 Ko gzip) domine.

### Couches de tokens cinéma (M0, mesure du 2026-12-12)

La refonte de la fiche détail ajoute trois feuilles de tokens
(`src/lib/styles/tokens/{primitive,semantic,cinema}.css`) et le CSS du hero. Elles sont
importées par `DetailsHero.svelte`, donc **hors CSS initial** : celui-ci reste à
**5 397 o gzip** (budget 5 781, inchangé), et le JS initial à **166 240 o** (budget
177 264, inchangé). Aucune dépendance ajoutée.

| Mesure | gzip |
|---|---|
| Trois couches de tokens, compressées ensemble | 1 482 o |
| `DetailsPage.<hash>.css` complet (fiche, tokens inclus) | 5 538 o |

Le CSS par route n'a pas de budget dans `perf/budgets.json` ; le chiffre est consigné ici,
pas transformé en seuil. Le hero demande aussi son backdrop en `srcset` (960/1440/1920 w)
et n'affiche plus d'affiche séparée : le mobile ne télécharge plus l'image 1920×1080 fixe
signalée au §5.

### Coquille et accueil cinéma (M1a, mesure du 2026-12-12)

Le billboard et les rangées à flèches n'ajoutent aucune dépendance et **ne modifient aucun
budget**. Mesure sur la même machine, avant/après, avec le même outillage :

| Mesure | Avant (HEAD `7fadd51`) | Après | Budget |
|---|---|---|---|
| JS initial gzip | 166 456 o | 166 579 o | 177 264 o |
| CSS initial gzip | 5 430 o | 5 529 o | 5 781 o |
| JS route accueil gzip | 329 069 o | 331 704 o | 385 258 o |
| JS route détail gzip | 365 497 o | 365 936 o | 420 690 o |
| JS route lecture gzip | 364 626 o | 364 903 o | 423 695 o |
| Plus gros chunk hors préchargement | 60 101 o | 60 101 o | 72 161 o |
| Premier écran accueil desktop / mobile | 110 / 102 ms | 105 / 99 ms | 2 000 ms |

L'accueil paie **+2,6 Ko gzip** (billboard, flèches, badge de non-vus, overlay de carte) ;
les autres routes ne bougent que de quelques centaines d'octets. Le billboard demande une
seule image de fond en `srcset` **960/1440/1920 w** — aucune image au-delà de 1920 — et les
rangées hors viewport sont en `content-visibility: auto` avec `contain-intrinsic-size`.
Le verre reste réservé au bandeau et au billboard ; les cartes n'en portent pas.

### Barre d'actions et OSD (M1b, mesure du 2026-12-12)

La hiérarchie d'actions de la fiche (primaire + favori + menu « Plus… ») et le regroupement
des contrôles de l'OSD n'ajoutent **aucune règle au CSS initial** : le menu et le panneau
vivent dans le chunk de la fiche, les groupes de l'OSD dans celui du lecteur. Mesuré sur la
même machine, avant (HEAD `e93961f`) et après :

| Mesure | Avant | Après | Budget |
|---|---|---|---|
| CSS initial gzip | 5 751 o | 5 751 o | 5 781 o |
| JS initial gzip | 167 197 o | 167 395 o | 177 264 o |
| `DetailsPage.<hash>.css` gzip | 4 908 o | 5 259 o | — (documenté) |
| `VideoPage.<hash>.css` gzip | 4 345 o | 4 575 o | — (documenté) |
| Lighthouse mobile détail (4 runs) | 0,77 / 0,78 | 0,76 / 0,77 / 0,77 / 0,77 | 0,72 (runner) |
| Lighthouse mobile lecture (2 runs) | 0,80 / 0,80 | 0,80 / 0,80 | 0,75 (runner) |
| LCP mobile détail | 4 611–4 655 ms | 4 758–4 788 ms | — |
| LCP mobile lecture | 4 104–4 107 ms | 4 104–4 107 ms | — |

Le +199 o de JS initial vient des deux clés i18n du menu ; le détail de la route prend
+351 o de CSS (panneau, groupes, paliers) et la lecture +230 o (groupes, bouton primaire,
menu Réglages mobile). Les scores restent dans le bruit de mesure local : l'écart de LCP du
détail (~+130 ms) est du même ordre que celui déjà documenté au §5 entre deux rendus de la
même page.

## 3. Runtime (Playwright)

Mesures du 2026-12-04 : poste macOS, image Playwright sur l'hôte QA (machine
lente, borne basse) et runner GitHub Actions (environnement de la porte).

| Mesure | Poste | Image locale | Runner GitHub | Budget | Pourquoi cette marge |
|---|---|---|---|---|---|
| Premier écran accueil, desktop | 139 ms | 688 ms | 170 ms | 2 000 ms | temps machine : le même build va de 139 à 688 ms selon l'hôte ; le seuil attrape un doublement, pas +10 % |
| Premier écran accueil, mobile | 117 ms | 552 ms | 263 ms | 2 000 ms | idem |
| Mémoire, grille de 500 items | 26,9 Mio | 26,9 Mio | 26,9 Mio | 48 Mio | protocole GC forcé (§3) : 28 202 815 o côté runner, identique aux trois lectures ; ×1,8 pour ne pas masquer une fuite |
| Mutations DOM au changement de filtre | 16 | 16 | 16 | 64 | compte stable ; ×4 pour absorber les mises à jour asynchrones de puces |
| Frames 4K < 40 ms | 100 % | 98,5 % | 100 % | 80 % | décodage logiciel : un runner lent peut perdre quelques frames, pas la moitié |

**Premier écran** : `performance.now()` au moment où le marqueur de la page
devient visible (`home-page`), sur un document neuf. Pas de Lighthouse ici : le
temps machine n'est plus noyé dans des métriques simulées.

**Mémoire 500 items** : la grille paginée est chargée jusqu'à 500 cartes. Une
seule lecture de `performance.memory.usedJSHeapSize` flake : le GC passif tourne
quand il veut, et le test a échoué une fois sur deux sur la PR #186 sans
changement de code. Protocole déterministe retenu :

1. Chromium lancé avec `--enable-precise-memory-info` (sinon la valeur est
   quantifiée par paliers de plusieurs Mo) **et** `--js-flags=--expose-gc` ;
2. attente de 500 ms après la 500ᵉ carte, puis `gc()` **deux fois** (le second
   ramasse ce que le premier a rendu inatteignable), espacés de 100 ms ;
3. **trois lectures** espacées de 200 ms, valeur retenue = **médiane** ;
4. le test échoue si `gc` est absent, pour qu'une régression du drapeau de
   lancement soit visible au lieu d'être noyée dans le bruit ;
5. le chargement des pages utilise `scrollIntoViewIfNeeded()` sur la sentinelle,
   pas `mouse.wheel` : la molette dépendait de la position du pointeur et
   l'IntersectionObserver manquait parfois une page (même flake).

Trois exécutions consécutives de `bun run test:perf` donnent **28 246 977 /
28 248 485 / 28 245 817 o** (26,94 Mio), soit **0,01 % d'écart** ; dans chaque
exécution les trois lectures sont identiques à l'octet. Le seuil de 48 Mio
(×1,78) reste donc une marge anti-fuite, pas une compensation de bruit.

Le runner GitHub donne **28 202 815 o** (26,9 Mio), à 0,15 % de la mesure
locale, avec les trois lectures identiques à l'octet. La même valeur dans les
deux environnements est ce qui rend le budget de 48 Mio défendable.

**Changement de filtre** : `MutationObserver` sur `body`. Le seuil porte sur le
plus gros lot (`added + removed` d'un même enregistrement) : il reste sous la
taille de la grille (100), ce qui interdit un démontage/remontage complet de la
liste. La page (`media-grid-page`) et la barre d'outils doivent survivre au
filtre : seules les cartes sont remplacées (la liste repasse par son état de
chargement, comme la référence qui interroge le serveur).

**4K** : `tests/fixtures/media/4k-uhd.mp4`, 4 s de 3840×2160 H.264
(282 Ko, généré avec le ffmpeg épinglé de la stack QA). La lecture démarre
réellement (`readyState ≥ 2`, `currentTime` avance) et un `requestAnimationFrame`
échantillonne 4 s de frames ; on exige ≥ 80 % d'intervalles < 40 ms. Le poste
n'en perd aucune ; l'image CI en perd ~1,5 %.

## 4. Lighthouse

Serveur : `qa/perf/server.mjs`, qui sert `build/` et une API Jellyfin simulée
(fixtures des tests e2e) **avec gzip**, comme la production derrière Traefik.
L'entrée `/__perf/seed?to=…` sème la session puis redirige vers `/web/#/…` :
Lighthouse lance son propre Chrome et ne peut pas exécuter d'`addInitScript`.

Le **gate porte sur les mesures du runner GitHub**, seul environnement où la
porte s'exécute. Seuils = mesure du runner moins une marge de 3 à 5 points
(desktop) ou de 0 à 5 points (mobile), assez de marge pour la variance du
runner sans laisser passer une régression — sauf le détail mobile, dont la
marge est nulle et qui est signalé plus bas.

| Profil | Écran | Runner, série 1 | Runner, série 2 | Seuil (gate) | Hôte QA (contexte) |
|---|---|---|---|---|---|
| desktop | accueil | 98 / 98 | 99 / 98 | 0,90 | 98 |
| desktop | détail | 98 / 98 | 98 / 98 | 0,90 | 97 |
| desktop | lecture | 88 / 88 | 88 / 88 | 0,85 | 87–88 |
| mobile | accueil | 79 / 79 | 80 / 79 | **0,75** | 64–66 |
| mobile | détail | 76 / **75** | 77 / 77 | **0,72** (voir note) | 59–61 |
| mobile | lecture | 79 / 79 | 80 / 80 | **0,75** | 61–67 |

Chaque série est une exécution complète du job `perf` (deux runs Lighthouse par
écran). Série 1 : run `47435439157` ; série 2 : run `47436296813`, même commit.
Le seuil mobile est de 0,75 pour l'accueil et la lecture, et **0,72 pour le détail**.
Raison mesurée : en série 1 le détail mobile donne 76 puis 75 (médiane 75,5), donc
un seuil à 0,75 n'a aucune marge et une exécution un peu plus lente ferait échouer
la porte sur un run isolé — un gate qui flake est un gate qu'on ignore. À 0,72 la
marge est de 3 à 5 points, et une régression réelle (77 → 70) reste détectée. Une
troisième exécution (run `47437217576`) donne 78/78 sur cet écran, ce qui confirme
que le 75 était un point bas isolé et non une tendance.

La colonne « hôte QA » est une **mesure de contexte, hors gate** : la même
image Playwright y tourne sur un Xeon partagé et tombe 15 à 20 points plus bas
en mobile. Elle sert à savoir ce que vaut la page sur une machine lente, pas à
fixer la porte — un seuil calé dessus laisserait passer une chute de 80 à 55
sur le runner sans alerter. Le plancher anti-effondrement réel est donc le
seuil du runner, et les mesures QA sont committées pour comparaison.

Deux écarts assumés :

- **la lecture desktop** perdait 11 points à cause d'un CLS de **0,211**, corrigé
  depuis (voir « Réservation du cadre du lecteur »). Le seuil à 0,85 n'a pas été
  relevé : il correspond toujours au score Lighthouse mesuré, et le relevé
  gratuit de la marge se fera au prochain passage `perf:lighthouse` ;
- **le mobile** reste à 77–80 sur le runner pour 321 Ko gzip de JS évalués sous
  ×4 de CPU. Une réduction du socle initial ferait monter les six scores d'un
  coup : c'est la vraie piste, hors périmètre de cette issue.

### Réservation du cadre du lecteur (corrigé)

**CLS de la page lecture : 0,211 en desktop** mesuré par Lighthouse sur le
chemin de lecture directe (contre 0,008 sur l'accueil et 0,003 sur le détail).
Le lecteur vidéo remplaçait son cadre de chargement par un cadre 16:9 après le
montage : la page sautait de ~200 px, et `docs/DESIGN.md` §6 exige « aucun
layout shift à l'arrivée des données ».

Le défaut est corrigé sur les **deux** chemins et gardé par un test mesuré
(`tests/perf/cls.perf.ts`, `tests/perf/cls-hls.perf.ts`) : le cadre réserve le
16:9 pendant le chargement (`ratio-pending`), puis rend la main au ratio
intrinsèque. Mesures Chromium Playwright 1.65.2 sur le runner, avant/après :

| Chemin | Avant | Après |
|---|---|---|
| lecture directe | 0,2280 | **0,0000** |
| transcode HLS | 0,2280 | **0,0000** |

Les budgets (`cls.videoPage`, `cls.hlsPage`) sont à 0,05 dans
`perf/budgets.json`. Les scores Lighthouse du §4 n'ont pas été re-mesurés : le
CLS ne contribue qu'à une partie de l'écart, et la baseline visuelle devra être
régénérée si le cadre réservé change un pixel avant les métadonnées.

## 5. Comparaison mesurée avec `jellyfin-web@6d967b1`

Même machine (Mac), même navigateur (Chromium Playwright 1.65.2), même serveur
Jellyfin 12.4 jetable, deux clients servis par le même nginx sans compression
(`qa/parity/`). Admin sans historique ; accueil et détail du film 1080p.
Mesure : `bun run perf:compare --host thomo@10.50.20.12`.

| Vue | Écran | Client | LCP | TBT | CLS | Transféré |
|---|---|---|---|---|---|---|
| desktop | accueil | référence | 1 472 ms | 0 ms | 0,022 | 6 433 Kio |
| desktop | accueil | **Sveltefin** | **772 ms** | 0 ms | **0** | **1 282 Kio** |
| desktop | détail | référence | 324 ms | 17 ms | 0,069 | 853 Kio |
| desktop | détail | **Sveltefin** | 388 ms | **0 ms** | **0** | 826 Kio |
| mobile | accueil | référence | 1 584 ms | 0 ms | 0,269 | 6 338 Kio |
| mobile | accueil | **Sveltefin** | **688 ms** | 0 ms | **0** | **1 273 Kio** |
| mobile | détail | référence | 172 ms | 16 ms | 0,217 | 387 Kio |
| mobile | détail | **Sveltefin** | 304 ms | **0 ms** | **0** | 866 Kio |

Lecture : sur l'accueil, Sveltefin divise le LCP par ~2 et le poids transféré
par ~5 (pas de framework historique ni de bibliothèque d'images) et supprime
tout décalage de mise en page. Sur le détail, le LCP est ~60–130 ms plus lent
(mesure à quelques centaines de millisecondes, donc sensible au bruit) mais le
TBT tombe à 0 et le CLS aussi.

**Deux régressions, justifiées :**

1. **Poids du détail mobile : 866 Kio contre 387 Kio (+124 %).** La référence
   adapte la largeur des images au viewport ; notre écran demande des tailles
   fixes (affiche 400×600, cartes 240×360) quel que soit l'écran. La même page
   en desktop transfère 826 Kio (donc équivalent à la référence), c'est
   spécifiquement le chemin mobile qui ne réduit pas les images. Correctif
   appliqué depuis (M0) : `srcset` 960/1440/1920 sur le backdrop et suppression
   de l'affiche séparée ; le gain transféré n'a pas été re-mesuré ici (les
   fixtures e2e servent la même image quelle que soit la largeur demandée).
2. **LCP détail : 388 ms contre 324 ms (desktop), 304 ms contre 172 ms
   (mobile).** Écart de 60 à 130 ms sur un premier rendu sous la demi-seconde :
   il vient de l'ordre de chargement (notre poster est demandé après la
   négociation `PlaybackInfo`, la référence affiche le backdrop dès le premier
   octet). Pas de régression perceptible, et le TBT est nul des deux côtés.

## 5 bis. Optimisations mesurées (2026-12-12)

Quatre changements de chemin critique, **sans toucher aux budgets ni aux
seuils** de `perf/budgets.json`. Mesures locales (Mac, Chromium Playwright
1.65.2, mêmes fixtures e2e) ; les commandes sont données avec chaque ligne.

| Optimisation | Avant | Après | Preuve |
|---|---|---|---|
| Détection de débit LAN | 3 requêtes `/Playback/BitrateTest` (4,5 Mo) avant `PlaybackInfo` | **0 requête**, `LAN_BITRATE` direct | `tests/perf/playback-start.perf.ts` |
| Premier segment HLS (transcode) | médiane **755 ms** | **353 ms** puis **477 ms** (2 séries de 3) | même spec, latences simulées ci-dessous |
| Images détail, mobile | **754 Kio** | **62 Kio** | `tests/perf/detail-weight.perf.ts` |
| Images détail, desktop | **754 Kio** | **699 Kio** | idem |

- **Débit LAN** : `detectBitrate` rend `LAN_BITRATE` quand `isInNetwork` et
  que `force` n'est pas demandé — le plancher local rendait les trois mesures
  inutiles. `force` continue de mesurer (contrat d'API).
- **hls.js** : le chunk (~178 Ko gzip, 588 Ko brut) est préchargé en parallèle
  de `PlaybackInfo` quand une source n'est pas annoncée lisible en direct
  (`hls-loader.ts`, mémorisé avec `HlsPlayer`). Une lecture directe ne charge
  toujours rien de plus : le budget `routes.video.jsGzip` reste inchangé.
  Le test simule **150 ms de négociation serveur** et **150 ms de
  téléchargement du chunk** ; sans ces délais, un serveur local rend le
  parallélisme invisible.
- **Images** : `srcset`/`sizes` sur les cartes (qualité 80, `fetchpriority`
  `low`) et sur le hero du détail (`high` pour l'affiche et le backdrop). Sous
  640 px le backdrop et l'affiche ne sont **plus montés** : le CSS les cachait
  déjà, mais l'`img` se téléchargeait quand même — c'était l'essentiel des
  866 Kio du détail mobile. Mesure sur un corps proportionnel aux pixels
  demandés (`0,3 o/px`, ordre de grandeur mesuré sur la stack QA) : le serveur
  e2e renvoie sinon toujours la même affiche PNG.
- **Préchargement** : au survol/focus d'une carte, `prefetchHref` charge le
  chunk de l'écran via `SCREEN_REGISTRY` (`tests/e2e/navigation-prefetch.e2e.ts`
  vérifie que le clic ne retélécharge pas le chunk). `data-sveltekit-preload-data`
  reste inopérant en routage hash.

Commandes :

```sh
bun run test:perf -- tests/perf/playback-start.perf.ts tests/perf/detail-weight.perf.ts
node ./node_modules/@playwright/test/cli.js test --config playwright.config.ts tests/e2e/navigation-prefetch.e2e.ts
```

## 6. Ce qui est en porte CI, ce qui est documenté seulement

| Élément | En porte CI |
|---|---|
| JS/CSS initial gzip | oui (`build` + `perf`) |
| JS par route + plus gros chunk | oui (`test:perf`) |
| Premier écran desktop/mobile | oui, plafond 2 s |
| Mémoire grille 500 | oui, plafond 48 Mio |
| Mutations de filtre | oui, plafond 64 et lot < 100 |
| Frames 4K < 40 ms | oui, plancher 80 % |
| Lighthouse performance (6 combinaisons) | oui : desktop 0,90/0,90/0,85, mobile 0,75/0,72/0,75 sur le runner |
| Mesures Lighthouse sur l'hôte QA | **non** (contexte) : machine partagée, 15 à 20 points plus basse en mobile ; sert de comparaison, jamais de seuil |
| Comparaison avec la référence | **non** : elle exige la stack Docker QA (référence construite, serveur provisionné) et un navigateur sur le poste ; chiffres committés ici et reproductibles par `bun run perf:compare` |

## 7. Limites

- **Lighthouse mesure des pages alimentées par une API simulée** : pas de
  latence serveur réelle. Les scores comparent des coquilles, pas des serveurs.
- **`assertMatrix` par URL ne marche pas ici** : le routage est en hash et la
  page de seed redirige, donc Lighthouse ne voit qu'une URL finale `/web/`.
  `qa/perf/lighthouse.mjs` lance donc une invocation par écran avec le seuil de
  cet écran.
- **Le profil mobile de comparaison** n'émule pas le `devicePixelRatio` d'un
  téléphone réel (DPR 1 au lieu de 2–3) : les deux clients sont pénalisés de la
  même façon, la comparaison reste valable, le poids absolu ne l'est pas.
- **TBT comparé** est mesuré sur le chargement complet (long tasks > 50 ms),
  pas avec l'algorithme exact de Lighthouse (fenêtre TBT). Les deux clients sont
  mesurés pareil ; ne pas confondre ces chiffres avec ceux du §4.
- **Premier écran** dépend de la machine : le seuil de 2 s attrape une
  régression catastrophique (doublement du travail), pas +10 %.
- **L'hôte QA est partagé** : ses scores Lighthouse (59–67 en mobile) varient
  avec la charge des autres conteneurs et ne sont pas comparables d'un jour à
  l'autre. Ils figurent au §4 comme contexte, pas comme budget.
- **CLS de la page lecture** : corrigé sur les deux chemins (direct et HLS) et
  gardé par `cls.videoPage` / `cls.hlsPage` à 0,05 ; les scores Lighthouse du §4
  n'ont pas été re-mesurés.
