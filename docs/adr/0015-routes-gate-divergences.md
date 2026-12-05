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

Le chiffre réel du run du 2026-12-05 (référence `4be956d`) est **50 pass / 6 divergences /
12 non-jouables sur 68 routes** (87 cas route × état). Il est régénérable par
`node qa/parity/routes.mjs` puis `node scripts/routes-report.mjs`.

Les cinq routes Live TV ne sont plus non-jouables : le harnais provisionne un tuner
M3U et un guide XMLTV réels sur le serveur jetable (`qa/lib/livetv.mjs`, fixtures
`qa/fixtures/livetv/`), attend la découverte mesurée des chaînes et des programmes,
puis joue les routes. Trois passent ; deux divergent sur le titre, ce qui est un
écart d'écran réel et non un manque d'état serveur.

Les trois écrans qui rendaient « Une erreur est survenue » contre un vrai serveur
(`/mypreferencesplayback`, `/mypreferencessubtitles`, `/dashboard/devices`) sont
corrigés par #191 : la cause était une clé d'`{#each}` dupliquée. Le serveur 12.4
renvoie plusieurs cultures pour un même code (`zho` ×5, `por` ×3, `spa` ×2) et une
ligne de `/Devices` par session, donc le même `DeviceId` plusieurs fois. La
frontière de route masquait l'exception (`svelte:boundary onerror={() => {}}`), d'où
« Une erreur est survenue ». Les options de langue sont désormais dédupliquées par
code et la table des appareils utilise une clé (appareil, utilisateur, index).
Des tests rejouent les réponses exactes du serveur neuf.

## Divergences (6) — état après #215

| Route                 | Constat mesuré                                                                                                                                                                                                                                                                                                                                                                  | Décision                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/dashboard/settings` | Référence : H1 « Paramètres » (`Settings`), entrée de navigation « Général » (`General`). Sveltefin rendait le conteneur générique avec le H1 « Général ».                                                                                                                                                                                                                     | **Fermée** : l'écran réel est livré (#213). Le H1 est « Paramètres » et l'entrée de navigation reste « Général », comme la référence ; `POST /System/Configuration` renvoie la configuration complète. Le gate le mesurera à la régénération après #215.                                                                                                      |
| `/queue`              | La référence n'est **pas** un écran de file : `src/apps/modern/routes/legacyRoutes/user.ts:47` monte `playback/queue/index` avec `isFullscreen: true` et `isNowPlayingBarEnabled: false` ; `src/apps/legacy/controllers/playback/queue/index.js` initialise `RemoteControl` sur `.remoteControlContent`, et `index.html` est l'OSD now-playing (titre vide sans lecture, accordéons Navigation / Send Message / Type Text, section playlist). Sveltefin rend le gestionnaire de file livré en #179. | **Assumée avec preuve** : même route, fonction différente. Forcer l'OSD reviendrait à supprimer une fonction livrée ; les contrôles de lecture restent couverts par `NowPlayingBar` et `PlayerOsd`. Le gate ne peut pas trouver de titre commun : la référence n'en a pas hors lecture. C'est une divergence de produit, pas un écran manquant. |
| `/dashboard/users`    | La référence émet `Unexpected null reference` (erreur console), Sveltefin est propre.                                                                                                                                                                                                                                                                                          | **Assumé** : erreur de la référence sur ce serveur ; le gate la signale, elle n'est pas corrigeable côté Sveltefin.                                                                                                                                                                                                                                          |
| `/userprofile`        | La référence émet `[userprofile] Unexpected null page reference`, Sveltefin est propre.                                                                                                                                                                                                                                                                                        | **Assumé** : même cas, bug de la référence.                                                                                                                                                                                                                                                                                                                  |
| `/dashboard/livetv/guide` | Référence « Xml TV », Sveltefin « Guide » (formulaire XMLTV complet des deux côtés). | **Assumée** : le libellé du fournisseur diffère (`Xml TV` servi par Jellyfin, `XMLTV` dans notre modèle). Aligner le libellé toucherait les écrans, hors périmètre du harnais. |
| `/livetv`                 | Référence : sections « En ce moment » et « Séries » ; Sveltefin : chaînes avec programme en cours et à suivre. | **Assumée** : les deux écrans sont fonctionnels mais sans section commune. La parité de mise en page relève de la porte visuelle, pas de ce gate structurel. |
## Divergences assumées (6)

| Route                     | Constat mesuré                                                                                  | Décision                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/dashboard/settings`     | Référence « Paramètres », Sveltefin « Général » (conteneur admin générique).                    | **Assumé provisoirement** : l'écran n'est pas livré ; le titre actif est l'onglet. À remplacer par l'écran réel.                                             |
| `/queue`                  | La référence affiche un OSD de lecture + accordéons ; Sveltefin affiche l'état vide de la file. | **Assumé** : la référence rend son lecteur audio global sur cette route ; la file est vide dans les deux cas. Le rendu détaillé relève de la porte visuelle. |
| `/dashboard/users`        | La référence émet `Unexpected null reference` (erreur console), Sveltefin est propre.           | **Assumé** : erreur de la référence sur ce serveur ; le gate la signale, elle n'est pas corrigeable côté Sveltefin.                                          |
| `/userprofile`            | La référence émet `[userprofile] Unexpected null page reference`, Sveltefin est propre.         | **Assumé** : même cas, bug de la référence.                                                                                                                  |
| `/dashboard/livetv/guide` | Référence « Xml TV », Sveltefin « Guide » (formulaire XMLTV complet des deux côtés).             | **Assumé** : le libellé du fournisseur diffère (`Xml TV` servi par Jellyfin, `XMLTV` dans le modèle Sveltefin). Aligner le libellé toucherait les tests d'écran, hors périmètre du harnais. |
| `/livetv`                 | Référence : sections « En ce moment » et « Séries » ; Sveltefin : chaînes « TV en direct » avec programme en cours et à suivre. | **Assumé** : les deux écrans sont fonctionnels mais sans section commune. La parité de mise en page relève de la porte visuelle, pas de ce gate structurel. |

## Non-jouables (12)

| Famille          | Routes                                                                                                               | Raison mesurée                                                                                                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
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
- Le tuner et le guide Live TV sont un **état serveur** posé par le harnais
  (`qa/lib/livetv.mjs`), pas une route. Si la découverte n'aboutit pas dans le délai,
  le run échoue avec l'état mesuré (`chaînes`, `programmes`, tâche `RefreshGuide`),
  jamais avec un « non-jouable » silencieux. L'état vide « sans tuner » a été
  volontairement retiré de la matrice : elle modélise des états de page, pas deux
  provisionnements serveur successifs.
