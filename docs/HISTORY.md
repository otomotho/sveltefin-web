# Historique du projet — décisions et tournants

> Récit daté des **décisions** et de leurs raisons. La liste exhaustive des changements est
> dans [`../CHANGELOG.md`](../CHANGELOG.md) (généré depuis les PR) ; les justifications
> techniques détaillées sont dans [`adr/`](adr/). Ce fichier explique _pourquoi_ le projet
> est dans cet état, pour qu'un repreneur ne refasse pas les mêmes arbitrages.
>
> Écrit le 2026-12-09. Les dates sont celles des merges et des décisions, pas des commits.

## Avant décembre 2026 — le cadre

Le projet naît d'un constat simple : `jellyfin-web` est lourd (1 225 fichiers, ~119 k lignes
dans `src/`, 4 applications) et son interface est le principal frein sur un serveur modeste.
L'objectif fixé : **une réimplémentation complète en Svelte, strictement équivalente**, livrée
comme drop-in `/web`, pour pouvoir basculer sans rien casser côté serveur.

Trois décisions fondatrices, prises dès les premiers ADR :

- **SvelteKit 3.4.1 + Svelte 5 + TypeScript strict** (ADR-0005), build statique SPA avec
  `paths.base='/web'` et routage par hash `#/…` (ADR-0001) — c'est ce qui rend le drop-in
  possible.
- **La parité se mesure, elle ne se déclare pas** (ADR-0003) : double exécution contre un
  vrai serveur Jellyfin jetable, artefacts générés et committés, `--check` en CI.
- **Licence GPL-2.0-or-later** (ADR-0004), compatible avec l'écosystème Jellyfin.

## 2026-12-02 → 12-03 — outillage et vitesse

- Comparaison Vite/Vitest vs Bun 1.4.5 (ADR-0002) : **Bun installe et teste**, **Node + Vite
  construit**. Le test runner de Bun avec `--conditions browser` est devenu la porte
  unitaire.
- `main` est **protégée** le 3/12 : PR obligatoire, checks requis, `enforce_admins`. Motif :
  deux merges successifs avaient laissé passer un check rouge.
- Le goulot de vitesse est identifié : **le fichier `api/client.ts` était touché par 8 PR sur
  8**. Résolution : découpage de la couche API en **18 domaines** (`src/lib/api/domains/*`)
  et règles visuelles mécaniques. Mesure : le débit passe de conflits systématiques à un
  `merge-tree` sans conflit.

## 2026-12-05 — M10 « veille de parité » et la fausse release

- Les milestones M0 → M9 sont clos. Le projet publie **`v13.0.0`**… aligné sur un commit de
  `master` qui déclarait `13.0.0`, **une version jamais publiée par l'amont**. C'est le
  tournant le plus important du projet (voir ci-dessous).
- M10 est lancé et clos le jour même : mesure de la dérive (`parity-drift.mjs`), job qui ouvre
  une PR ouverte pour un bump mécanique ou une issue pour une décision, matrice de
  compatibilité, fraîcheur des 12 artefacts générés.
- Renovate passe en **mode approbation par dashboard** : zéro PR de version, seules les
  vulnérabilités et les digests sont automatiques.
- Thomas fixe l'ordre : **« on finit le dev d'abord, on migre après »** — la bascule cluster
  attend la fin du développement, pas l'inverse.

## 2026-12-06 — le réalignement sur la release (PR #225)

Constat : suivre `master` obligeait à chaque fois à recalculer une cible mouvante et
produisait des versions qui n'existaient pas chez l'amont. **Nouvelle politique, écrite dans
`docs/COMPATIBILITY.md`** :

- on épingle la **dernière release publiée** — aujourd'hui `v12.4` (`0a580ce`, 2026-10-26) ;
- `master` devient un **canal de veille**, jamais une cible d'épinglage ;
- notre numéro suit la release (`12.4.0`) ;
- un écart n'est admis que s'il est **interne** (mécanisme), jamais sur le contrat HTTP.

Les trois portes lourdes sont rejouées contre `v12.4` : contrat API **116/116**, routes
55/68, drop-in 30/30. Le delta `v12.4 → master` (595 commits, 368 fichiers) est documenté
comme matière du prochain bump, pas comme travail à faire.

Le même jour, cinq PR ferment la boucle :

| PR   | Apport                                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| #226 | drapeaux de lancement Playwright **par moteur** — la matrice WebKit était rouge parce qu'un drapeau Chromium était posé sur `use` racine |
| #227 | la dérive vise la **dernière release**, et seul un tag peut être épinglé (échec fermé)                                                   |
| #228 | **porte d'identité d'API** : 206/211 méthodes conformes, 5 écarts justifiés, 51 manques listés                                           |
| #229 | le système d'issue par release est enfin **testé** (création unique, mise à jour, pas de réouverture)                                    |
| #230 | le README publie la parité d'API mesurée, pas seulement le contrat                                                                       |

## 2026-12-07 — la note 1–10, mesurée avant d'être codée

Question de Thomas : « plutôt qu'un like/dislike, un système pour noter sur 5 ou 10 ? ».
La release 12.4 a retiré like/dislike ; son apiclient ne connaît que `likes: boolean`.

Plutôt que de répondre de mémoire (une note interne disait « Jellyfin n'a pas de note 1–10 »),
**mesure sur un Jellyfin 12.4.0 réel** :

- `POST /Users/{uid}/Items/{id}/Rating` ne prend qu'un booléen — la note interne avait raison
  pour cet endpoint ;
- mais **`POST /UserItems/{itemId}/UserData?userId=…` accepte `{"Rating": n}`** : 0–10,
  décimales persistées, 11 et −1 en HTTP 400, `null` ≡ 0, relu dans `UserData.Rating` ;
- effet de bord mesuré : **`Rating ≥ 6,5 ⇒ Likes: true`** — c'est le serveur qui dérive le
  like de la note.

Deuxième mesure, sur la spec OpenAPI de Simkl : les notes y sont des **entiers 1–10**, les
valeurs hors bornes sont **ignorées silencieusement**, et un retrait passe par
`/sync/ratings/remove` — jamais 0.

Décision : **échelle 1–10 entiers**, 5 étoiles à demi-étoiles (10 crans), films et séries
seulement (Simkl ne note pas les épisodes).

### Le tournant « en plugin »

Thomas recadre : _« en plugin, car les devs de Jellyfin sont des giga racistes »_. Traduction
en architecture, et c'est devenu la règle du projet : **le cœur reste 1:1 avec la release,
tout ajout vit dans `src/lib/plugins/`** et s'active par `config.json`. Ce ne sont pas des
plugins tiers installables (liste statique, composants importés au build) ; une config ne
peut pas exécuter de code arbitraire. Sans plugin actif, le comportement est celui de la
release, et un test négatif le prouve à chaque CI.

## 2026-12-07 → 12-08 — la saga perf (et la leçon de mesure)

La note livrée en plugin (#232) fait passer **détails mobile de 0,77 à 0,70** (seuil Lighthouse
0,72) avec **TBT de 110 à 300 ms** : l'import dynamique au montage évaluait le module et
injectait le CSS dans une tâche longue.

- #234 : import **statique** dans le chunk de route + étoile **masquée** (2 nœuds au lieu de 6) → retour à 0,77.
- #235/#236 : les 10 boutons radio sont remplacés par **un seul `role="slider"`** (3 éléments
  focusables au lieu de 11, flèches de télécommande) ; au passage, la porte axe attrape une
  vraie régression (`label-content-name-mismatch` sur le bouton « 8/10 »), corrigée.

**Leçon de méthode** : j'avais posé comme critère `TBT(détails) − TBT(accueil) ≤ 40 ms`. C'est
faux — **avant** le plugin, détails coûtait déjà ~70 ms de plus que l'accueil. La bonne
preuve est le breakdown `mainthread-work-breakdown` : les tâches longues sont dans le chunk
applicatif partagé, aucune n'est imputable au plugin. Un critère de perf doit nommer ce
qu'il mesure.

## 2026-12-08 → 12-09 — Simkl, et l'agent qui s'est arrêté

Thomas veut que ses notes partent sur Simkl, et précise **« je ne suis pas le seul à
l'utiliser »** : la connexion doit se faire depuis l'UI, **par utilisateur**. D'où la
séparation retenue : le `client_id` identifie l'application (config d'instance), le token
identifie la personne (localStorage, clé `sveltefin.simkl.token.<userId>`), et le **PIN est
le login** (Simkl n'offre pas d'identifiant/mot de passe aux applications).

L'agent qui écrivait le plugin s'est arrêté au bout de 20 h sans progression. Le travail
était sur le disque mais non commité : il a été repris, rendu cohérent (le test du PIN visait
un composant supprimé et un token global), **commité sur sa branche** et préservé dans une
**draft PR #238**. C'est la raison de la règle ajoutée au workflow : un agent bloqué doit
commiter avant d'être arrêté.

## Ce que l'histoire dit du futur

Trois réflexes ont émergé et doivent survivre au changement de main :

1. **Mesurer avant de coder** — les deux fois où une affirmation interne s'est révélée fausse
   (« pas de note 1–10 », « 595 commits »), une mesure sur le système réel a tranché.
2. **Ne jamais relever un seuil pour passer une porte** — un budget ajusté masque une
   régression ; on corrige le coût, ou on change la _mesure_ (par ex. 3 runs + médiane),
   jamais la barre.
3. **Le cœur reste 1:1** — les besoins produit passent par des plugins ; un écart de contrat
   se déclare (avec preuve serveur) ou se corrige, il ne se subit pas.

## 2026-12-12 — lecture : plein écran réel et qualité HDR

Deux défauts signalés après la bascule en production : « pas un vrai plein écran » et « la
qualité est dégueulasse ». Mesuré sur le serveur réel plutôt que supposé :

- **Qualité** : la commande ffmpeg du transcode HLS relabellisait un source HDR
  (`DOVIWithHDR10Plus`, BT.2020/PQ) en BT.709 **sans conversion**
  (`setparams=color_primaries=bt709:…`) parce que `<EnableTonemapping>` valait `false` dans
  `encoding.xml` : image délavée, contrastes écrasés. Et le preset NVENC `auto` produisait
  `-preset p1`, le plus rapide et le plus flou, à 25 Mbit/s sur du 4K. Mesures : p1 ≈ 113 fps
  et p4 ≈ 76 fps sur un extrait 4K24 (3,2× le temps réel), donc p4 est tenable. Retenu :
  `EnableTonemapping=true` (`bt2390`, mode/range `auto`) et `EncoderPreset=medium` → `p4`.
  La case vit dans les données du serveur (PVC), pas dans git : la commande API de
  réapplication est documentée dans le README du cluster.
- **Plein écran** : l'API Fullscreen était bien appelée sur la scène, mais `:fullscreen`
  n'avait aucun style : le média restait borné par `max-height: calc(100vh - header - 48px)`,
  d'où des bandes noires et un lecteur qui ne remplissait jamais l'écran. Ajout des règles
  `:fullscreen`/`:-webkit-full-screen` (scène 100 vw × 100 vh, média `max-height: 100vh`),
  plus un **repli CSS** (`pseudo-fullscreen`, sortie par Échap) quand l'API est absente ou
  refusée — iOS, permission navigateur, iframe — au lieu d'un `requestFullscreen` silencieux
  sans effet. Deux tests e2e vérifient que la hauteur maximale du média devient la hauteur de
  la fenêtre, avec et sans l'API. Piège payé : **Svelte élague les sélecteurs CSS dont la
  classe n'apparaît pas dans le template** ; `.pseudo-fullscreen` (ajoutée par JS) a disparu
  du CSS compilé jusqu'à passer la règle en `:global(...)`.

### Menu Qualité dans le lecteur

Le réglage existait seulement dans Paramètres → Lecture ; en cours de film, aucun moyen de
brider ou d'augmenter la qualité sans quitter le lecteur. Le menu est un portage de
`qualityOptions.js` de la référence (`0a580ce`) : « Auto » (détection) plus les 14 paliers
120 Mbps → 420 kbps, filtrés par le débit de la source et complétés par **un** palier
au-dessus d'elle (pour lire sans bridage). Les codecs efficaces (HEVC/AV1/VP9 ≤ 20 Mbit/s)
majorent le débit de référence de 1,5×, comme l'amont. Le choix écrit les mêmes préférences
que l'écran Paramètres (`enableautobitrate…` / `maxbitrate…`), donc il est visible des deux
côtés, puis **renégocie au même endroit** sans démonter la scène : le plein écran survit au
changement (contrairement à un `load()` complet). `0` réactive la détection automatique.

## 2026-12-12 — Jellyfin Media Player : le pont natif, en Svelte

JMP charge **le client web du serveur** dans un QWebEngine et injecte
`window.NativeShell` + un pont QWebChannel `window.api.player`. Avec sveltefin, il affichait
« Aucune source lisible » : QtWebEngine n'annonce aucun codec, le profil navigateur n'a donc
ni direct play ni profil de transcode, et le serveur renvoie zéro source. Le plugin
`mpvVideoPlayer` de Jellyfin (≈950 lignes couplées à `playbackmanager`, `appRouter`,
`dashboard`…) n'était pas portable.

Décision : reprendre **le protocole**, pas le plugin. `src/lib/playback/jmp.ts` détecte le pont
(`AppHost.getDeviceProfile` **et** `apiPromise`, ce qui exclut les autres `NativeShell` comme
Tizen), utilise le **profil mpv fourni par JMP** pour négocier (direct play de tout), puis
charge le flux dans mpv via `api.player.load(url, {startMilliseconds}, streamdata, audio,
subtitle)` et expose une **façade `HTMLMediaElement`** (`JmpMediaElement`) : l'OSD, le
reporting et la page continuent de lire `currentTime`/`duration`/`paused`/`volume`/`buffered`
et d'écouter `timeupdate`/`playing`/… sans savoir que le lecteur est natif. Les unités sont
converties (mpv : millisecondes). `JmpPlayer.svelte` rend la page transparente
(`html.jmp-video`, le webview de JMP est déjà transparent) et appelle
`setVideoRectangle(0,0,0,0)` ; le plein écran passe par `host:fullscreen` au lieu de l'API du
navigateur ; les changements de piste se font à chaud (`setAudioStream`/`setSubtitleStream`)
et le décalage des sous-titres par `setSubtitleDelay`. Couverture : 11 tests unitaires sur le
pont/la façade + un e2e qui injecte un faux JMP et vérifie le profil négocié, l'URL
`Static=true` chargée dans mpv, la classe de transparence et le plein écran délégué.
