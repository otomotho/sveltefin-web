# ADR-0015 — Gate routes : divergences assumées et routes non-jouables

- **Statut** : accepté
- **Date** : 2026-12-05
- **Contexte** : issue #77 (M8) — la matrice `parity/routes.json` compte 68 routes
  (65 écrans + 3 auxiliaires). Le gate dual-run les joue sur `jellyfin-web@6d967b1`
  et sur Sveltefin, contre le même serveur Jellyfin 12.4 jetable.

## Décision

Le gate compare la **présence des éléments structurants** (titre, contenu principal,
actions), l'absence d'écran blanc et l'absence d'erreur console. Il ne compare ni le
texte exact, ni la mise en page, ni le pixel : ces points restent couverts par les
portes visuelle et API. Une route est :

- **pass** si les deux clients rendent les mêmes structures, sans erreur console ;
- **divergence** si la structure ou les erreurs diffèrent (liste ci-dessous) ;
- **non-jouable** si le serveur jetable n'a pas l'état nécessaire (raison mesurée).

Le chiffre réel du run du 2026-12-05 est **44 pass / 7 divergences / 17 non-jouables
sur 68 routes** (87 cas route × état). Il est régénérable par
`node qa/parity/routes.mjs` puis `node scripts/routes-report.mjs`.

## Divergences assumées (7)

| Route                     | Constat mesuré                                                                                  | Décision                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/mypreferencesplayback`  | Sveltefin affiche « Une erreur est survenue », la référence rend les réglages.                  | **À corriger** : bug de l'écran Sveltefin (même cause probable que `/mypreferencessubtitles`). Suivi dédié.                                                  |
| `/mypreferencessubtitles` | Idem.                                                                                           | **À corriger** : même bug.                                                                                                                                   |
| `/dashboard/devices`      | Sveltefin affiche « Une erreur est survenue », la référence rend la liste.                      | **À corriger** : erreur de l'écran Sveltefin.                                                                                                                |
| `/dashboard/settings`     | Référence « Paramètres », Sveltefin « Général » (conteneur admin générique).                    | **Assumé provisoirement** : l'écran n'est pas livré ; le titre actif est l'onglet. À remplacer par l'écran réel.                                             |
| `/queue`                  | La référence affiche un OSD de lecture + accordéons ; Sveltefin affiche l'état vide de la file. | **Assumé** : la référence rend son lecteur audio global sur cette route ; la file est vide dans les deux cas. Le rendu détaillé relève de la porte visuelle. |
| `/dashboard/users`        | La référence émet `Unexpected null reference` (erreur console), Sveltefin est propre.           | **Assumé** : erreur de la référence sur ce serveur ; le gate la signale, elle n'est pas corrigeable côté Sveltefin.                                          |
| `/userprofile`            | La référence émet `[userprofile] Unexpected null page reference`, Sveltefin est propre.         | **Assumé** : même cas, bug de la référence.                                                                                                                  |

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
- Les quatre points « à corriger » doivent être traités dans leurs écrans ; ils ne
  sont pas masqués par une tolérance.
- Le proxy nginx `/web/ConfigurationPages` a été ajouté au harnais : sans lui, la
  référence plantait son layout admin (`pagesInfo.map is not a function`) et tous
  les écrans `/dashboard/*` étaient faussement en échec.
