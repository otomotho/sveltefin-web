# ADR-0015 — Gate routes : divergences assumées et routes non-jouables

- **Statut** : accepté
- **Date** : 2026-12-05, révisé le 2026-12-06 après #217 et #218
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

Le chiffre réel du run du 2026-12-06 (référence `4be956d`, après #217 et #218) est
**55 pass / 3 divergences / 10 non-jouables sur 68 routes** (87 cas route × état). Il est
régénérable par `node qa/parity/routes.mjs` puis `node scripts/routes-report.mjs`.

Les cinq routes Live TV sont jouées et **passent toutes** : le harnais provisionne un
tuner M3U et un guide XMLTV réels sur le serveur jetable (`qa/lib/livetv.mjs`, fixtures
`qa/fixtures/livetv/`), attend la découverte mesurée (3 chaînes, 141 programmes, tâche
`RefreshGuide` en `Idle`), puis joue les routes. Titres mesurés des deux côtés :

| Route | Référence | Sveltefin |
| --- | --- | --- |
| `/livetv` | `En ce moment`, `Séries` | `TV en direct`, `En ce moment`, `Séries` |
| `/dashboard/livetv/guide` | `Xml TV` | `Xml TV` |
| `/dashboard/livetv` | `Appareils tuner`, `Fournisseurs de données de guides TV`, `XMLTV` | mêmes sections sous la coquille admin |
| `/dashboard/livetv/tuner` | `Configuration du Tuner TV en direct` | même titre sous la coquille admin |
| `/dashboard/livetv/recordings` | `DVR`, `Paramètres d'enregistrement par défaut`, … | mêmes sections sous la coquille admin |

Le titre de page supplémentaire (`TV en direct`) côté Sveltefin est un regroupement de
libellés toléré par le comparateur : au moins un titre de la référence est commun, aucune
erreur console des deux côtés. « Xml TV » est un libellé **fixe** du gabarit
`src/components/tvproviders/xmltv.template.html` de la référence, pas le nom d'un
fournisseur servi par Jellyfin ; le H1 reprend ce libellé, la liste d'administration garde
« XMLTV » comme `getProviderName`.

Les trois écrans qui rendaient « Une erreur est survenue » contre un vrai serveur
(`/mypreferencesplayback`, `/mypreferencessubtitles`, `/dashboard/devices`) sont
corrigés par #191 : la cause était une clé d'`{#each}` dupliquée. Le serveur 12.4
renvoie plusieurs cultures pour un même code (`zho` ×5, `por` ×3, `spa` ×2) et une
ligne de `/Devices` par session, donc le même `DeviceId` plusieurs fois. La
frontière de route masquait l'exception (`svelte:boundary onerror={() => {}}`), d'où
« Une erreur est survenue ». Les options de langue sont désormais dédupliquées par
code et la table des appareils utilise une clé (appareil, utilisateur, index).
Des tests rejouent les réponses exactes du serveur neuf.

## Divergences (3) — état après #217 et #218

| Route              | Constat mesuré                                                                                                                                                                                                                                                                                                                                                                  | Décision                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/queue`           | La référence n'est **pas** un écran de file : `src/apps/modern/routes/legacyRoutes/user.ts:47` monte `playback/queue/index` avec `isFullscreen: true` et `isNowPlayingBarEnabled: false` ; `src/apps/legacy/controllers/playback/queue/index.js` initialise `RemoteControl` sur `.remoteControlContent`, et `index.html` est l'OSD now-playing (titre vide sans lecture, accordéons Navigation / Send Message / Type Text, section playlist). Sveltefin rend le gestionnaire de file livré en #179. | **Assumée avec preuve** : même route, fonction différente. Forcer l'OSD reviendrait à supprimer une fonction livrée ; les contrôles de lecture restent couverts par `NowPlayingBar` et `PlayerOsd`. Le gate ne peut pas trouver de titre commun : la référence n'en a pas hors lecture. C'est une divergence de produit, pas un écran manquant. |
| `/dashboard/users` | La référence émet `Unexpected null reference` (2 erreurs console, états `chargé` et `vide`), Sveltefin est propre.                                                                                                                                                                                                                                                            | **Assumé** : erreur de la référence sur ce serveur ; le gate la signale, elle n'est pas corrigeable côté Sveltefin.                                                                                                                                                                                                                                          |
| `/userprofile`     | La référence émet `[userprofile] Unexpected null page reference` (2 erreurs console), Sveltefin est propre.                                                                                                                                                                                                                                                                    | **Assumé** : même cas, bug de la référence.                                                                                                                                                                                                                                                                                                                  |

## Non-jouables (10)

| Famille          | Routes                                                                                          | Raison mesurée                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Wizard           | `/wizard/user`, `/wizard/library`, `/wizard/settings`, `/wizard/remoteaccess`, `/wizard/finish` | Les étapes sont séquentielles ; Sveltefin garde la séquence et redirige vers `#/wizard/start`. Seul `/wizard/start` est une URL autonome comparable.                                             |
| Routes publiques | `/addserver`, `/selectserver`, `/forgotpassword`, `/forgotpasswordpin`                          | Le client de référence est servi par la même origine que le serveur, auto-découvert : il redirige vers `#/login?...&url=<route>`. La route existe mais n'est pas adressable dans ce déploiement. |
| Page serveur     | `/configurationpage`                                                                            | `/web/ConfigurationPages` est vide : aucune page de plugin à encadrer dans les fixtures.                                                                                                         |

`/lyrics` et `/video` ne sont plus non-jouables : la matrice démarre une lecture réelle
(`POST /Sessions/{id}/Playing`, `PlayNow`) dans le navigateur de la référence et attend
`NowPlayingItem` avant de capturer (voir #218).

## Conséquences

- Le gate CI compare le run frais aux résultats committés : une route qui passe et
  devient divergence/non-jouable fait échouer le job `routes` ; une divergence déjà
  connue ne bloque pas.
- `scripts/routes-report.mjs --check` bloque la release si une route de
  `parity/routes.json` manque ou si le rapport n'a pas été régénéré.
- Les points « à corriger » ont été traités dans leurs écrans (#191, #213, #217, #218) ;
  les trois divergences restantes sont assumées, sans tolérance qui masquerait une erreur.
- Le proxy nginx `/web/ConfigurationPages` a été ajouté au harnais : sans lui, la
  référence plantait son layout admin (`pagesInfo.map is not a function`) et tous
  les écrans `/dashboard/*` étaient faussement en échec.
- Le tuner et le guide Live TV sont un **état serveur** posé par le harnais
  (`qa/lib/livetv.mjs`), pas une route. Si la découverte n'aboutit pas dans le délai,
  le run échoue avec l'état mesuré (`chaînes`, `programmes`, tâche `RefreshGuide`),
  jamais avec un « non-jouable » silencieux. L'état vide « sans tuner » a été
  volontairement retiré de la matrice : elle modélise des états de page, pas deux
  provisionnements serveur successifs.
