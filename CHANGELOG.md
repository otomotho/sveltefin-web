# Journal des modifications

Généré par `node scripts/changelog.mjs` depuis les PR fusionnées (conventional commits).
Ne pas éditer à la main : la prochaine release régénère ce fichier.

## 12.4.0 — 2026-12-06

Alignement sur la **dernière release publiée** de `jellyfin/jellyfin-web` : tag `v12.4`
(commit `0a580ce`, publié le 2026-10-26, `package.json` = `12.4.0`), au lieu du commit de
`master` qui déclarait `13.0.0`.

Ce n'est pas une régression de version mais un changement de politique : le livrable suit
les releases, `master` devient un canal de veille. L'historique `13.0.0` ci-dessous reste
la trace de la preview alignée sur master.

### Changements

- **Référence épinglée sur la release `v12.4`** : `version.json` passe à `12.4.0`,
  `reference.version` à `12.4.0`, `reference.commit` à `0a580ce`, date de publication
  `2026-10-26` (parity).
- **Artefacts régénérés contre `v12.4`** : `PARITY.md`, `parity/*.json`,
  `api-catalog.json`, `routes.manifest.json`, catalogues de locales, `api-report.md`,
  `drift-report.md` (parity).
- **Delta `v12.4` → master documenté comme canal preview** : 368 fichiers et 595 commits,
  API `+4/-13` (116 membres à la release contre 107 sur master), 1 locale de plus sur
  master (parity).
- **Localisation de la politique** : `docs/COMPATIBILITY.md` décrit désormais « on épingle
  les releases », notre numéro suit la release, et un écart n'est admis que s'il est
  interne (jamais sur le contrat HTTP) (docs).

## 13.0.0 — 2026-12-05

Référence de parité : `jellyfin/jellyfin-web@6d967b1` (2026-12-01).

### Ajouts

- benchmark Vite/Vitest vs Bun 1.4.5 (ADR-0002) (tooling) — [#83](https://github.com/otomotho/sveltefin-web/pull/83)
- médiathèque et provisioning Jellyfin dual-run (qa) — [#85](https://github.com/otomotho/sveltefin-web/pull/85)
- harnais MSW, fixtures Jellyfin et factories (tests) — [#86](https://github.com/otomotho/sveltefin-web/pull/86)
- routeur hash et table de routes typée (router) — [#88](https://github.com/otomotho/sveltefin-web/pull/88)
- générateur d'inventaire mesuré (routes, API, plugins, i18n, thèmes) (parity) — [#87](https://github.com/otomotho/sveltefin-web/pull/87)
- preuve drop-in /web pour Jellyfin et Ferrofin (qa) — [#89](https://github.com/otomotho/sveltefin-web/pull/89)
- cadre applicatif — layout, header, drawer et navigation (shell) — [#92](https://github.com/otomotho/sveltefin-web/pull/92)
- les 10 thèmes de la référence en tokens CSS (theme) — [#95](https://github.com/otomotho/sveltefin-web/pull/95)
- 109 locales paresseuses, pluriels, formats et RTL (i18n) — [#96](https://github.com/otomotho/sveltefin-web/pull/96)
- authentification, session persistante et déconnexion (session) — [#97](https://github.com/otomotho/sveltefin-web/pull/97)
- écran #/login, branding, utilisateurs récents et retour (login) — [#99](https://github.com/otomotho/sveltefin-web/pull/99)
- états explicites, hors ligne et service worker versionné (ui) — [#100](https://github.com/otomotho/sveltefin-web/pull/100)
- service d'entrées clavier, media keys et Media Session (input) — [#101](https://github.com/otomotho/sveltefin-web/pull/101)
- store de préférences et clés localStorage de parité (prefs) — [#102](https://github.com/otomotho/sveltefin-web/pull/102)
- harnais de parité dual-run + scénario login (qa) — [#103](https://github.com/otomotho/sveltefin-web/pull/103)
- page d'accueil, sections et cartes (home) — [#104](https://github.com/otomotho/sveltefin-web/pull/104)
- page détails pour tous les types d'item (details) — [#106](https://github.com/otomotho/sveltefin-web/pull/106)
- grilles Films, Mixte et Vidéos personnelles (media-grid) — [#107](https://github.com/otomotho/sveltefin-web/pull/107)
- bibliothèque de séries et navigation saison/épisode (tv) — [#110](https://github.com/otomotho/sveltefin-web/pull/110)
- navigation artistes, albums, morceaux et genres (music) — [#111](https://github.com/otomotho/sveltefin-web/pull/111)
- active le scénario dual-run home (qa) — [#112](https://github.com/otomotho/sveltefin-web/pull/112)
- recherche instantanée, suggestions et résultats par catégorie (search) — [#113](https://github.com/otomotho/sveltefin-web/pull/113)
- neutraliser les images de fixture dans la porte visuelle (qa) — [#114](https://github.com/otomotho/sveltefin-web/pull/114)
- liste, détail ordonné et file de lecture (Closes #26) (playlists) — [#115](https://github.com/otomotho/sveltefin-web/pull/115)
- grille de clips, tri de la référence et file de lecture (musicvideos) — [#117](https://github.com/otomotho/sveltefin-web/pull/117)
- collections, détail et ajout/retrait d'items (boxsets) — [#116](https://github.com/otomotho/sveltefin-web/pull/116)
- bibliothèque de livres et lecteur EPUB sandboxé (books) — [#119](https://github.com/otomotho/sveltefin-web/pull/119)
- vue liste triable, sélection et navigation par dossiers (list) — [#126](https://github.com/otomotho/sveltefin-web/pull/126)
- cinq regles visuelles mecaniques par vue (qa) — [#129](https://github.com/otomotho/sveltefin-web/pull/129)
- registre d'ecrans pilote par table (router) — [#128](https://github.com/otomotho/sveltefin-web/pull/128)
- lecteurs PDF et comics CBZ (books) — [#130](https://github.com/otomotho/sveltefin-web/pull/130)
- sélection et ajout de serveur (servers) — [#132](https://github.com/otomotho/sveltefin-web/pull/132)
- autorisation d'un appareil par code (quickconnect) — [#133](https://github.com/otomotho/sveltefin-web/pull/133)
- lecteur HLS hls.js (playback) — [#135](https://github.com/otomotho/sveltefin-web/pull/135)
- assistant de configuration en six étapes (wizard) — [#136](https://github.com/otomotho/sveltefin-web/pull/136)
- reporting de progression, reprise et seuil vu (playback) — [#138](https://github.com/otomotho/sveltefin-web/pull/138)
- sous-titres SRT, VTT et ASS (libass-wasm) (playback) — [#137](https://github.com/otomotho/sveltefin-web/pull/137)
- changement de pistes audio et sous-titres (playback) — [#141](https://github.com/otomotho/sveltefin-web/pull/141)
- moteur audio, file et instant mix (playback) — [#142](https://github.com/otomotho/sveltefin-web/pull/142)
- OSD vidéo (chapitres, trickplay, pistes, auto-masquage) (playback) — [#143](https://github.com/otomotho/sveltefin-web/pull/143)
- veille, still-watching et controle d'acces (playback) — [#145](https://github.com/otomotho/sveltefin-web/pull/145)
- SyncPlay — groupes, horloge et correction de dérive (playback) — [#146](https://github.com/otomotho/sveltefin-web/pull/146)
- cast Chromecast et contrôle de session (playback) — [#148](https://github.com/otomotho/sveltefin-web/pull/148)
- cadre admin, navigation et garde (dashboard) — [#149](https://github.com/otomotho/sveltefin-web/pull/149)
- liste, affichage, métadonnées et NFO (libraries) — [#151](https://github.com/otomotho/sveltefin-web/pull/151)
- taches planifiees du dashboard (tasks) — [#152](https://github.com/otomotho/sveltefin-web/pull/152)
- liste, catalogue, dépôts et configuration (plugins) — [#153](https://github.com/otomotho/sveltefin-web/pull/153)
- journal d’activité paginé (activity) — [#154](https://github.com/otomotho/sveltefin-web/pull/154)
- appareils et sessions du dashboard (devices) — [#159](https://github.com/otomotho/sveltefin-web/pull/159)
- clés API du dashboard (keys) — [#160](https://github.com/otomotho/sveltefin-web/pull/160)
- journaux du serveur (logs) — [#157](https://github.com/otomotho/sveltefin-web/pull/157)
- accueil admin, widgets et sessions live (dashboard) — [#163](https://github.com/otomotho/sveltefin-web/pull/163)
- éditeur de bibliothèque et scan (libraries) — [#164](https://github.com/otomotho/sveltefin-web/pull/164)
- éditeur de métadonnées et images (metadata) — [#165](https://github.com/otomotho/sveltefin-web/pull/165)
- sauvegardes du serveur — liste, création et restauration (backups) — [#166](https://github.com/otomotho/sveltefin-web/pull/166)
- image de marque et aperçu de connexion (branding) — [#167](https://github.com/otomotho/sveltefin-web/pull/167)
- réglages de lecture (reprise, streaming, transcodage, trickplay) (playback) — [#168](https://github.com/otomotho/sveltefin-web/pull/168)
- administration TV en direct — tuners, guide, DVR (livetv) — [#169](https://github.com/otomotho/sveltefin-web/pull/169)
- profil utilisateur et avatars (profile) — [#174](https://github.com/otomotho/sveltefin-web/pull/174)
- pages de préférences utilisateur (preferences) — [#175](https://github.com/otomotho/sveltefin-web/pull/175)
- édition de playlists (créer, ajouter, retirer, réordonner) (playlists) — [#176](https://github.com/otomotho/sveltefin-web/pull/176)
- barre globale et mini-lecteur persistant (now-playing) — [#177](https://github.com/otomotho/sveltefin-web/pull/177)
- page paroles synchronisées et non synchronisées (lyrics) — [#178](https://github.com/otomotho/sveltefin-web/pull/178)
- page file de lecture (queue) — [#179](https://github.com/otomotho/sveltefin-web/pull/179)
- compatibilité des URLs et écrans legacy restants (router) — [#181](https://github.com/otomotho/sveltefin-web/pull/181)
- cible navigateurs basse, es-check et polyfills minimaux (build) — [#183](https://github.com/otomotho/sveltefin-web/pull/183)
- layout TV et navigation spatiale (tv) — [#185](https://github.com/otomotho/sveltefin-web/pull/185)

### Corrections

- serveur Node concurrent et ports isolés par worktree (e2e) — [#150](https://github.com/otomotho/sveltefin-web/pull/150)

### Documentation

- statut reel du projet et issue du test flaky (readme) — [#140](https://github.com/otomotho/sveltefin-web/pull/140)
- recadre M6 activite, accueil dashboard et dette a11y (backlog) — [#170](https://github.com/otomotho/sveltefin-web/pull/170)
- etat du projet apres M6 (readme) — [#171](https://github.com/otomotho/sveltefin-web/pull/171)
- m4-01 est like/dislike, pas une note 1-10 (backlog) — [#173](https://github.com/otomotho/sveltefin-web/pull/173)
- etat du projet apres M4 (readme) — [#180](https://github.com/otomotho/sveltefin-web/pull/180)
- etat du projet apres M7 (readme) — [#187](https://github.com/otomotho/sveltefin-web/pull/187)

### Construction et CI

- Playwright dans l'image epinglee, sans installation (e2e) — [#127](https://github.com/otomotho/sveltefin-web/pull/127)
- remesurer le budget de bundle apres M3 — [#144](https://github.com/otomotho/sveltefin-web/pull/144)

### Maintenance

- decouper les livres en EPUB (#24) et PDF/CBZ (backlog) — [#120](https://github.com/otomotho/sveltefin-web/pull/120)
- milestone M9 pipeline et velocite (backlog) — [#125](https://github.com/otomotho/sveltefin-web/pull/125)
- découper le client en domaines pour supprimer les conflits dashboard (api) — [#161](https://github.com/otomotho/sveltefin-web/pull/161)
- chevauchement, alignement en-tête et routeur piloté par le manifeste (visual) — [#162](https://github.com/otomotho/sveltefin-web/pull/162)

### Autres

- M0: scaffold SvelteKit 3.4.1 + Svelte 5 en SPA statique — [#84](https://github.com/otomotho/sveltefin-web/pull/84)
- M1: couche API typée (@jellyfin/sdk) et politique réseau — [#91](https://github.com/otomotho/sveltefin-web/pull/91)
- M1: découverte serveur et gestion de connexions (#11) — [#94](https://github.com/otomotho/sveltefin-web/pull/94)
- M0: CI GitHub Actions, budgets de bundle et badges — [#90](https://github.com/otomotho/sveltefin-web/pull/90)
- M0: porte visuelle — captures multi-breakpoints et HTML valide (#82) — [#105](https://github.com/otomotho/sveltefin-web/pull/105)
- M2: filtres, tri, pagination et état d'URL (#29) — [#121](https://github.com/otomotho/sveltefin-web/pull/121)
- M3: négociation PlaybackInfo et profil d'appareil — [#131](https://github.com/otomotho/sveltefin-web/pull/131)
- M3: direct play et direct stream (#33) — [#134](https://github.com/otomotho/sveltefin-web/pull/134)
- M3: Live TV — chaînes, guide et lecture en direct (#39) — [#147](https://github.com/otomotho/sveltefin-web/pull/147)
- M6: réseau et certificats (#63) — [#158](https://github.com/otomotho/sveltefin-web/pull/158)
- M6: utilisateurs — liste, ajout, édition (onglets) — [#156](https://github.com/otomotho/sveltefin-web/pull/156)
- M4: favoris, notes et marquage vu/non vu — [#172](https://github.com/otomotho/sveltefin-web/pull/172)
- M7: accessibilité (WCAG AA) — audit axe, clavier, journaux sémantiques — [#182](https://github.com/otomotho/sveltefin-web/pull/182)
- M7: compatibilité des plugins client — divergence assumée et prouvée (#72) — [#184](https://github.com/otomotho/sveltefin-web/pull/184)
- M7: budgets de performance et Lighthouse CI (#75) — [#186](https://github.com/otomotho/sveltefin-web/pull/186)
