# ADR-0015 — Gate routes : divergences assumées et routes non-jouables

- **Statut** : accepté
- **Date** : 2026-12-05, révisé le 2026-12-06 après #217, #218 et l'issue 216, puis
  réépinglé sur la release `v12.4` le 2026-12-06
- **Contexte** : issue #77 (M8) — la matrice `parity/routes.json` compte 68 routes
  (65 écrans + 3 auxiliaires). Le gate dual-run les joue sur la référence épinglée
  (`version.json`, désormais la release `v12.4` = `0a580ce`, publiée le 2026-10-26) et sur
  Sveltefin, contre le même serveur Jellyfin 12.4 jetable.

## Décision

Le gate compare la **présence des éléments structurants** (titre, contenu principal,
actions), l'absence d'écran blanc et l'absence d'erreur console. Il ne compare ni le
texte exact, ni la mise en page, ni le pixel : ces points restent couverts par les
portes visuelle et API. Une route est :

- **pass** si les deux clients rendent les mêmes structures, sans erreur console ;
- **divergence** si la structure ou les erreurs diffèrent (liste ci-dessous) ;
- **non-jouable** si le serveur jetable n'a pas l'état nécessaire (raison mesurée).

Le chiffre réel du run du 2026-12-06 (référence `v12.4` = `0a580ce`, release publiée le
2026-10-26) est **55 pass / 3 divergences / 10 non-jouables sur 68 routes** (87 cas
route × état), identique au run précédent mesuré sur master `4be956d`. Il est régénérable
par `node qa/parity/routes.mjs` puis `node scripts/routes-report.mjs`.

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

## Réépinglage sur la release `v12.4` (2026-12-06)

La politique change : on épingle la dernière release publiée, plus un commit de master.
`v12.4` (`0a580ce`) est une branche `release-12.z` non fusionnée dans master ; l'écart
avec master est donc documenté en comparaison à deux points dans `parity/drift-report.md`
(canal preview : 595 commits, 368 fichiers, API `+4/-13`, 1 locale de plus).

Les trois portes rejouées contre `v12.4` :

| Porte | Compte mesuré |
|---|---|
| Contrat API | **116/116 verts** — 91 exercés contre le serveur jetable, 25 locaux assertés, 0 non-exerçable |
| Routes dual-run | **55 pass / 3 divergences / 10 non-jouables** (87 cas, identiques au run master) |
| Drop-in (Jellyfin 12.4 + Ferrofin 1.5.3) | **30/30 parcours**, 0 résidu |

Le contrat API grandit parce que la release appelle encore l'apiclient legacy : 13 membres
présents à `v12.4` et absents de master (`authenticateUserByName`, `cancelPackageInstallation`,
`getAlbumArtists`, `getArtist`, `getArtists`, `getNamedConfiguration`, `getPublicUsers`,
`getQuickConnect`, `getRootFolder`, `quickConnect`, `restartServer`, `updateItem`,
`updateUserPolicy`). Cinq sont exercés par notre client ; les huit autres sont des
**écarts internes** déclarés `local` dans `parity/api-catalog.json` (notre modèle passe par
`/Persons`, `/Items`, `/UserViews`, `authenticate()`…), jamais des écarts de contrat HTTP :
le serveur servi reste le même, seule la forme de l'appel côté bundle change.

Un détail de mécanisme a dû être corrigé dans le harnais : `jellyfin-web` v12.4 appelle
`/Users/authenticatebyname` en minuscules alors que la route Jellyfin est insensible à la
casse. La comparaison du gate est désormais insensible à la casse — ce n'est pas un écart
de contrat, seulement une normalisation d'URL.

## Divergences (3) — état après #217 et #218

| Route              | Constat mesuré                                                                                                                                                                                                                                                                                                                                                                  | Décision                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/queue`           | La référence n'est **pas** un écran de file : `src/apps/modern/routes/legacyRoutes/user.ts:47` monte `playback/queue/index` avec `isFullscreen: true` et `isNowPlayingBarEnabled: false` ; `src/apps/legacy/controllers/playback/queue/index.js` initialise `RemoteControl` sur `.remoteControlContent`, et `index.html` est l'OSD now-playing (titre vide sans lecture, accordéons Navigation / Send Message / Type Text, section playlist). Sveltefin rend le gestionnaire de file livré en #179, **plus** la télécommande de l'issue 216 (voir « Emplacement de la télécommande »). | **Assumée avec preuve** : même route, fonctions complémentaires. La file livrée reste la fonction première ; la télécommande de session distante la rejoint comme panneau secondaire, ce qui rétablit la fonction de la référence sur la même URL sans supprimer le gestionnaire de file. Les contrôles de lecture locaux restent couverts par `NowPlayingBar` et `PlayerOsd`. Le gate ne peut pas trouver de titre commun : la référence n'en a pas hors lecture. C'est une divergence de produit, pas un écran manquant. |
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

## Emplacement de la télécommande (issue 216)

Deux emplacements étaient défendables : `#/queue` à côté du gestionnaire de
file, ou l'OSD quand la session active est distante. **Décision : `#/queue`**,
sous la forme d'un panneau secondaire replié par défaut, au-dessus de la file.

Pourquoi, avec le comportement réel de la référence :

- la référence monte `RemoteControl` dans `playback/queue/index.js` et lui passe
  `.remoteControlContent` : la fonction vit bien sur la route `#/queue`, pas
  dans un OSD séparé ;
- la télécommande et l'OSD ne couvrent pas le même cas : `PlayerOsd` et
  `NowPlayingBar` n'existent que lorsque **ce** navigateur joue un média. Quand
  on regarde la TV, le téléphone ne joue rien — il n'a donc pas d'OSD à étendre.
  L'option « dans l'OSD » aurait exigé d'inventer un OSD sans lecteur local ;
- l'usage réel visé (téléphone en main, TV qui joue) passe par le bouton file de
  la barre now-playing : c'est la même route, et l'utilisateur y trouve l'état
  de lecture, les commandes et la file ;
- le gestionnaire de file (#179) reste intact : la télécommande est **additive**
  et repliée par défaut. Tant qu'elle est fermée, aucun `GET /Sessions` n'est
  émis ; les comportements et tests de la file ne changent pas.

Le retour d'état n'est jamais optimiste : l'état affiché vient de
`GET /Sessions` (polling de 5 s pendant que le panneau est ouvert) et chaque
commande est suivie d'un rechargement. La cible est une session
`SupportsRemoteControl` dont le `DeviceId` n'est pas celui de cet onglet ;
s'il y en a plusieurs, un sélecteur permet de changer, et la sélection reste
stable tant que la session existe.

Après le panneau, le **côté cible** est livré : `RemoteReceiver` est monté une
fois par le layout, s'abonne aux messages WebSocket `GeneralCommand` et
`Playstate` de la session (`subscribeSessionCommands`, canal libéré au
démontage) et applique ce qui est applicable au lecteur local qui possède la
sortie (`PlaybackSession.active`, `<video>` de `VideoPage` ou `<audio>` du
moteur audio). Aucun média n'est créé.

Commandes réellement appliquées après réception :

| Message | Commande | Effet |
| --- | --- | --- |
| `Playstate` | `Pause`, `Unpause`, `PlayPause` | pause/reprise du lecteur actif |
| `Playstate` | `Stop` | arrêt (la page vidéo revient en arrière) |
| `Playstate` | `Seek` (`SeekPositionTicks`) | repositionnement |
| `Playstate` | `NextTrack`, `PreviousTrack` | piste suivante/précédente |
| `GeneralCommand` | `DisplayMessage` | message affiché en surimpression (même sans lecture) |
| `GeneralCommand` | `Play`, `Pause`, `Unpause`, `Stop` | mêmes effets (noms défensifs) |
| `GeneralCommand` | `Mute`, `Unmute`, `ToggleMute` | sourdine du lecteur actif |
| `GeneralCommand` | `SetVolume` (0–100), `VolumeUp`, `VolumeDown` | volume du lecteur actif |

Explicitement **ignorées** (retour `unsupported`, aucun effet partiel) :
`Rewind`/`FastForward` (le pas de saut dépend du modèle d'entrées de l'écran),
`SendString` (pas de cible de saisie fiable sur un écran TV), et toutes les
commandes de navigation (`MoveUp`, `GoHome`, `ToggleFullscreen`…). Une commande
portant un `DeviceId` ou `SessionId` qui n'est pas celui de ce client est rejetée
avant toute action. Le message Jellyfin standard ne porte pas ces champs : le
ciblage repose alors sur le fait que le serveur envoie la commande sur la
connexion de la session visée. Le e2e deux contextes prouve la réaction du
`<video>` de la TV (pause, reprise, seek, message) et qu'une commande adressée à
un autre appareil ne déclenche rien.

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
