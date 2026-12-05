# ADR-0015 — Gate routes : divergences assumées et routes non-jouables

- **Statut** : accepté
- **Date** : 2026-12-05
- **Contexte** : issue #77 (M8) — la matrice `parity/routes.json` compte 68 routes
  (65 écrans + 3 auxiliaires). Le gate dual-run les joue sur la référence épinglée
  (`version.json`, aujourd'hui `4be956d`) et sur Sveltefin, contre le même serveur
  Jellyfin 12.4 jetable.

## Décision

Le gate compare la **présence des éléments structurants** (titre, contenu principal,
actions), l'absence d'écran blanc et l'absence d'erreur console. Il ne compare ni le
texte exact, ni la mise en page, ni le pixel : ces points restent couverts par les
portes visuelle et API. Une route est :

- **pass** si les deux clients rendent les mêmes structures, sans erreur console ;
- **divergence** si la structure ou les erreurs diffèrent (liste ci-dessous) ;
- **non-jouable** si le serveur jetable n'a pas l'état nécessaire (raison mesurée).

Le dernier run mesuré (2026-12-05, référence `6d967b1`) est **47 pass / 4 divergences /
17 non-jouables sur 68 routes** (87 cas route × état). Il est régénérable par
`node qa/parity/routes.mjs` puis `node scripts/routes-report.mjs`.

Ce chiffre est **volontairement laissé tel quel** : le harnais lit désormais le pin dans
`version.json` (`4be956d`), et la campagne sera rejouée d'un bloc après le tuner Live TV
(#215), qui rend cinq routes jouables. Le rapport versionné reste donc la mesure de
l'ancienne référence jusqu'à cette régénération ; les correctifs de cette PR sont prouvés
localement par leurs tests unitaires et e2e.

Les trois écrans qui rendaient « Une erreur est survenue » contre un vrai serveur
(`/mypreferencesplayback`, `/mypreferencessubtitles`, `/dashboard/devices`) sont
corrigés par #191 : la cause était une clé d'`{#each}` dupliquée. Le serveur 12.4
renvoie plusieurs cultures pour un même code (`zho` ×5, `por` ×3, `spa` ×2) et une
ligne de `/Devices` par session, donc le même `DeviceId` plusieurs fois. La
frontière de route masquait l'exception (`svelte:boundary onerror={() => {}}`), d'où
« Une erreur est survenue ». Les options de langue sont désormais dédupliquées par
code et la table des appareils utilise une clé (appareil, utilisateur, index).
Des tests rejouent les réponses exactes du serveur neuf.

## Divergences (4) — état après #213

| Route                 | Constat mesuré                                                                                                                                                                                                                                                                                                                                                                  | Décision                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/dashboard/settings` | Référence : H1 « Paramètres » (`Settings`), entrée de navigation « Général » (`General`). Sveltefin rendait le conteneur générique avec le H1 « Général ».                                                                                                                                                                                                                     | **Fermée** : l'écran réel est livré (#213). Le H1 est « Paramètres » et l'entrée de navigation reste « Général », comme la référence ; `POST /System/Configuration` renvoie la configuration complète. Le gate le mesurera à la régénération après #215.                                                                                                      |
| `/queue`              | La référence n'est **pas** un écran de file : `src/apps/modern/routes/legacyRoutes/user.ts:47` monte `playback/queue/index` avec `isFullscreen: true` et `isNowPlayingBarEnabled: false` ; `src/apps/legacy/controllers/playback/queue/index.js` initialise `RemoteControl` sur `.remoteControlContent`, et `index.html` est l'OSD now-playing (titre vide sans lecture, accordéons Navigation / Send Message / Type Text, section playlist). Sveltefin rend le gestionnaire de file livré en #179. | **Assumée avec preuve** : même route, fonction différente. Forcer l'OSD reviendrait à supprimer une fonction livrée ; les contrôles de lecture restent couverts par `NowPlayingBar` et `PlayerOsd`. Le gate ne peut pas trouver de titre commun : la référence n'en a pas hors lecture. C'est une divergence de produit, pas un écran manquant. |
| `/dashboard/users`    | La référence émet `Unexpected null reference` (erreur console), Sveltefin est propre.                                                                                                                                                                                                                                                                                          | **Assumé** : erreur de la référence sur ce serveur ; le gate la signale, elle n'est pas corrigeable côté Sveltefin.                                                                                                                                                                                                                                          |
| `/userprofile`        | La référence émet `[userprofile] Unexpected null page reference`, Sveltefin est propre.                                                                                                                                                                                                                                                                                        | **Assumé** : même cas, bug de la référence.                                                                                                                                                                                                                                                                                                                  |

## Non-jouables (17)

| Famille          | Routes                                                                                                               | Raison mesurée                                                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Live TV          | `/livetv`, `/dashboard/livetv`, `/dashboard/livetv/guide`, `/dashboard/livetv/recordings`, `/dashboard/livetv/tuner` | `TunerHosts=0`, `ListingProviders=0` : aucun tuner ni guide sur le serveur de fixtures.                                                                                                          |
| Lecture en cours | `/lyrics`, `/video`                                                                                                  | La référence exige une session de lecture et redirige vers `#/home` ; le serveur jetable n'en a pas.                                                                                             |
| Wizard           | `/wizard/user`, `/wizard/library`, `/wizard/settings`, `/wizard/remoteaccess`, `/wizard/finish`                      | Les étapes sont séquentielles ; Sveltefin garde la séquence et redirige vers `#/wizard/start`. Seul `/wizard/start` est une URL autonome comparable.                                             |
| Routes publiques | `/addserver`, `/selectserver`, `/forgotpassword`, `/forgotpasswordpin`                                               | Le client de référence est servi par la même origine que le serveur, auto-découvert : il redirige vers `#/login?...&url=<route>`. La route existe mais n'est pas adressable dans ce déploiement. |
| Page serveur     | `/configurationpage`                                                                                                 | `/web/ConfigurationPages` est vide : aucune page de plugin à encadrer dans les fixtures.                                                                                                         |

## Conséquences

- Le gate CI compare le run frais aux résultats committés : une route qui passe et
  devient divergence/non-jouable fait échouer le job `routes` ; une divergence déjà
  connue ne bloque pas.
- `scripts/routes-report.mjs --check` bloque la release si une route de
  `parity/routes.json` manque ou si le rapport n'a pas été régénéré.
- Les points « à corriger » ont été traités dans leurs écrans (#191) et les
  divergences restantes sont assumées, sans tolérance qui masquerait une erreur.
- Le proxy nginx `/web/ConfigurationPages` a été ajouté au harnais : sans lui, la
  référence plantait son layout admin (`pagesInfo.map is not a function`) et tous
  les écrans `/dashboard/*` étaient faussement en échec.
