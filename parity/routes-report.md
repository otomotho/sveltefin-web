# Routes — gate dual-run M8

Généré par `node scripts/routes-report.mjs` depuis `parity/routes.json` (68 routes) et `parity/routes-results.json`. Ne pas éditer à la main.

- Référence : `jellyfin-web@6d967b1 (6d967b1e8b1662bcbe03d27c41f391dd3288fcae)` ; run `20261205T011349Z-routes` (SSH thomo@10.50.20.12).
- Viewport des captures : desktop-1440x900.
- Lots fusionnés : `20261205T010612Z-routes` (public), `20261205T010849Z-routes` (user), `20261205T011349Z-routes` (admin).
- Matrice : 62 routes après provisioning, 6 routes de wizard jouées sur serveur froid ; 87 cas route × état.

## Chiffre réel

- **44/68 routes sans divergence mesurée** (éléments structurants présents et comparables, aucune erreur console, aucun écran blanc) ;
- 7/68 divergences mesurées (détail ci-dessous, à assumer ou corriger) ;
- 17/68 non-jouables sur le serveur jetable, avec la raison mesurée (Live TV sans tuner, lecture en cours absente, séquence du wizard, garde de session de la référence).

Ce n'est pas un « 68/68 » : 68 routes sont inventoriées, 44 passent la comparaison, 7 divergent et 17 ne peuvent pas être jouées contre ce serveur sans état supplémentaire.

Les 68 entrées sont 65 routes d’écran + 3 routes auxiliaires (`/dashboard`, `/metadata`, `/configurationpage`).

## Matrice

| # | Route | Catégorie | États | Statut | Scénario | Raison | Capture |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | `/addserver` | public | chargé=non-jouable | **non-jouable** | routes:chargé | la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Faddserver) : le client est servi par la même origine que le serveur, qui est auto-découvert | `qa/parity/artifacts/20261205T010612Z-routes/screenshots/addserver-charge-reference.png` |
| 2 | `/books` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/books-charge-reference.png` |
| 3 | `/boxsets` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/boxsets-charge-reference.png` |
| 4 | `/configurationpage` | admin | chargé=non-jouable | **non-jouable** | routes:chargé | aucune page de configuration de plugin exposée par le serveur (`/web/ConfigurationPages` vide) : la route n’a pas de contenu à encadrer | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/configurationpage-charge-reference.png` |
| 5 | `/dashboard` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-charge-reference.png` |
| 6 | `/dashboard/activity` | admin | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-activity-charge-reference.png` |
| 7 | `/dashboard/backups` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-backups-charge-reference.png` |
| 8 | `/dashboard/branding` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-branding-charge-reference.png` |
| 9 | `/dashboard/devices` | admin | chargé=divergence, vide=pass | **divergence** | routes:chargé + routes:vide | aucun titre commun : référence « Appareils » / sveltefin « Une erreur est survenue » | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-devices-charge-reference.png` |
| 10 | `/dashboard/keys` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-keys-charge-reference.png` |
| 11 | `/dashboard/libraries` | admin | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-libraries-charge-reference.png` |
| 12 | `/dashboard/libraries/display` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-libraries-display-charge-reference.png` |
| 13 | `/dashboard/libraries/metadata` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-libraries-metadata-charge-reference.png` |
| 14 | `/dashboard/libraries/nfo` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-libraries-nfo-charge-reference.png` |
| 15 | `/dashboard/livetv` | admin | chargé=non-jouable | **non-jouable** | routes:chargé | aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0) | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-livetv-charge-reference.png` |
| 16 | `/dashboard/livetv/guide` | admin | chargé=non-jouable | **non-jouable** | routes:chargé | aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0) | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-livetv-guide-charge-reference.png` |
| 17 | `/dashboard/livetv/recordings` | admin | chargé=non-jouable | **non-jouable** | routes:chargé | aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0) | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-livetv-recordings-charge-reference.png` |
| 18 | `/dashboard/livetv/tuner` | admin | chargé=non-jouable | **non-jouable** | routes:chargé | aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0) | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-livetv-tuner-charge-reference.png` |
| 19 | `/dashboard/logs` | admin | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-logs-charge-reference.png` |
| 20 | `/dashboard/logs/:file` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-logs-file-charge-reference.png` |
| 21 | `/dashboard/networking` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-networking-charge-reference.png` |
| 22 | `/dashboard/playback/resume` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-playback-resume-charge-reference.png` |
| 23 | `/dashboard/playback/streaming` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-playback-streaming-charge-reference.png` |
| 24 | `/dashboard/playback/transcoding` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-playback-transcoding-charge-reference.png` |
| 25 | `/dashboard/playback/trickplay` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-playback-trickplay-charge-reference.png` |
| 26 | `/dashboard/plugins` | admin | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-plugins-charge-reference.png` |
| 27 | `/dashboard/plugins/:pluginId` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-plugins-pluginid-charge-reference.png` |
| 28 | `/dashboard/plugins/repositories` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-plugins-repositories-charge-reference.png` |
| 29 | `/dashboard/settings` | admin | chargé=divergence | **divergence** | routes:chargé | aucun titre commun : référence « Paramètres » / sveltefin « Général » ; Sveltefin rend le conteneur admin générique (écran non livré) | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-settings-charge-reference.png` |
| 30 | `/dashboard/tasks` | admin | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-tasks-charge-reference.png` |
| 31 | `/dashboard/tasks/:id` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-tasks-id-charge-reference.png` |
| 32 | `/dashboard/users` | admin | chargé=divergence, vide=divergence | **divergence** | routes:chargé + routes:vide | référence : 2 erreur(s) console — Unexpected null reference ; référence : 2 erreur(s) console — Unexpected null reference | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-users-charge-reference.png` |
| 33 | `/dashboard/users/:userId/:tab` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-users-userid-tab-charge-reference.png` |
| 34 | `/dashboard/users/add` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/dashboard-users-add-charge-reference.png` |
| 35 | `/details` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/details-charge-reference.png` |
| 36 | `/forgotpassword` | public | chargé=non-jouable | **non-jouable** | routes:chargé | la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fforgotpassword) : le client est servi par la même origine que le serveur, qui est auto-découvert | `qa/parity/artifacts/20261205T010612Z-routes/screenshots/forgotpassword-charge-reference.png` |
| 37 | `/forgotpasswordpin` | public | chargé=non-jouable | **non-jouable** | routes:chargé | la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fforgotpasswordpin) : le client est servi par la même origine que le serveur, qui est auto-découvert | `qa/parity/artifacts/20261205T010612Z-routes/screenshots/forgotpasswordpin-charge-reference.png` |
| 38 | `/home` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/home-charge-reference.png` |
| 39 | `/homevideos` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/homevideos-charge-reference.png` |
| 40 | `/list` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/list-charge-reference.png` |
| 41 | `/livetv` | user | chargé=non-jouable | **non-jouable** | routes:chargé | aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0) | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/livetv-charge-reference.png` |
| 42 | `/login` | public | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010612Z-routes/screenshots/login-charge-reference.png` |
| 43 | `/lyrics` | user | chargé=non-jouable | **non-jouable** | routes:chargé | la référence exige une lecture en cours (elle redirige vers #/home sans session de lecture) ; le serveur jetable n’en a pas, Sveltefin rend l’écran avec l’élément fourni | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/lyrics-charge-reference.png` |
| 44 | `/metadata` | admin | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/metadata-charge-reference.png` |
| 45 | `/mixed` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mixed-charge-reference.png` |
| 46 | `/movies` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/movies-charge-reference.png` |
| 47 | `/music` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/music-charge-reference.png` |
| 48 | `/musicvideos` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/musicvideos-charge-reference.png` |
| 49 | `/mypreferencescontrols` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferencescontrols-charge-reference.png` |
| 50 | `/mypreferencesdisplay` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferencesdisplay-charge-reference.png` |
| 51 | `/mypreferenceshome` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferenceshome-charge-reference.png` |
| 52 | `/mypreferencesmenu` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferencesmenu-charge-reference.png` |
| 53 | `/mypreferencesplayback` | user | chargé=divergence | **divergence** | routes:chargé | aucun titre commun : référence « Réglages audio » / sveltefin « Une erreur est survenue » | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferencesplayback-charge-reference.png` |
| 54 | `/mypreferencessubtitles` | user | chargé=divergence | **divergence** | routes:chargé | aucun titre commun : référence « Sous-titres » / sveltefin « Une erreur est survenue » | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/mypreferencessubtitles-charge-reference.png` |
| 55 | `/playlists` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/playlists-charge-reference.png` |
| 56 | `/queue` | user | chargé=divergence | **divergence** | routes:chargé | aucun titre commun : référence « Navigation » / sveltefin « File de lecture » | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/queue-charge-reference.png` |
| 57 | `/quickconnect` | user | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/quickconnect-charge-reference.png` |
| 58 | `/search` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/search-charge-reference.png` |
| 59 | `/selectserver` | public | chargé=non-jouable | **non-jouable** | routes:chargé | la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fselectserver) : le client est servi par la même origine que le serveur, qui est auto-découvert | `qa/parity/artifacts/20261205T010612Z-routes/screenshots/selectserver-charge-reference.png` |
| 60 | `/tv` | user | chargé=pass, vide=pass | **pass** | routes:chargé + routes:vide |  | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/tv-charge-reference.png` |
| 61 | `/userprofile` | user | chargé=divergence | **divergence** | routes:chargé | référence : 2 erreur(s) console — [userprofile] Unexpected null page reference | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/userprofile-charge-reference.png` |
| 62 | `/video` | user | chargé=non-jouable | **non-jouable** | routes:chargé | la référence exige une lecture en cours (elle redirige vers #/home sans session de lecture) ; le serveur jetable n’en a pas, Sveltefin rend l’écran avec l’élément fourni | `qa/parity/artifacts/20261205T010849Z-routes/screenshots/video-charge-reference.png` |
| 63 | `/wizard/finish` | wizard | chargé=non-jouable | **non-jouable** | routes:chargé | Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-finish-charge-reference.png` |
| 64 | `/wizard/library` | wizard | chargé=non-jouable | **non-jouable** | routes:chargé | Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-library-charge-reference.png` |
| 65 | `/wizard/remoteaccess` | wizard | chargé=non-jouable | **non-jouable** | routes:chargé | Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-remoteaccess-charge-reference.png` |
| 66 | `/wizard/settings` | wizard | chargé=non-jouable | **non-jouable** | routes:chargé | Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-settings-charge-reference.png` |
| 67 | `/wizard/start` | wizard | chargé=pass | **pass** | routes:chargé |  | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-start-charge-reference.png` |
| 68 | `/wizard/user` | wizard | chargé=non-jouable | **non-jouable** | routes:chargé | Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome | `qa/parity/artifacts/20261205T011349Z-routes/screenshots/wizard-user-charge-reference.png` |

## Divergences mesurées

- `/dashboard/devices` — [chargé] aucun titre commun : référence « Appareils » / sveltefin « Une erreur est survenue »
- `/dashboard/settings` — [chargé] aucun titre commun : référence « Paramètres » / sveltefin « Général » ; [chargé] Sveltefin rend le conteneur admin générique (écran non livré)
- `/dashboard/users` — [chargé] référence : 2 erreur(s) console — Unexpected null reference ; [vide] référence : 2 erreur(s) console — Unexpected null reference
- `/mypreferencesplayback` — [chargé] aucun titre commun : référence « Réglages audio » / sveltefin « Une erreur est survenue »
- `/mypreferencessubtitles` — [chargé] aucun titre commun : référence « Sous-titres » / sveltefin « Une erreur est survenue »
- `/queue` — [chargé] aucun titre commun : référence « Navigation » / sveltefin « File de lecture »
- `/userprofile` — [chargé] référence : 2 erreur(s) console — [userprofile] Unexpected null page reference

## Non-jouables (raison mesurée)

- `/addserver` — la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Faddserver) : le client est servi par la même origine que le serveur, qui est auto-découvert
- `/configurationpage` — aucune page de configuration de plugin exposée par le serveur (`/web/ConfigurationPages` vide) : la route n’a pas de contenu à encadrer
- `/dashboard/livetv` — aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0)
- `/dashboard/livetv/guide` — aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0)
- `/dashboard/livetv/recordings` — aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0)
- `/dashboard/livetv/tuner` — aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0)
- `/forgotpassword` — la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fforgotpassword) : le client est servi par la même origine que le serveur, qui est auto-découvert
- `/forgotpasswordpin` — la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fforgotpasswordpin) : le client est servi par la même origine que le serveur, qui est auto-découvert
- `/livetv` — aucun tuner Live TV sur le serveur jetable (TunerHosts=0, ListingProviders=0)
- `/lyrics` — la référence exige une lecture en cours (elle redirige vers #/home sans session de lecture) ; le serveur jetable n’en a pas, Sveltefin rend l’écran avec l’élément fourni
- `/selectserver` — la référence sert cette route derrière sa garde de session (redirection #/login?serverid=cfaa14bc4b35491185e22a942d580521&url=%2Fselectserver) : le client est servi par la même origine que le serveur, qui est auto-découvert
- `/video` — la référence exige une lecture en cours (elle redirige vers #/home sans session de lecture) ; le serveur jetable n’en a pas, Sveltefin rend l’écran avec l’élément fourni
- `/wizard/finish` — Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome
- `/wizard/library` — Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome
- `/wizard/remoteaccess` — Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome
- `/wizard/settings` — Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome
- `/wizard/user` — Sveltefin garde la séquence du wizard : accès direct redirigé vers #/wizard/start. L’écran existe et est joué dans la séquence, pas comme URL autonome

## Méthode et tolérance

Chaque route est jouée **deux fois** (référence `jellyfin-web@6d967b1` figée, puis build Sveltefin) contre le **même** serveur Jellyfin 12.4 jetable, au même viewport 1440×900. Un client anonyme, un compte utilisateur et un compte administrateur sont ouverts une fois par client ; les routes publiques utilisent un contexte vierge. Les captures sont des artefacts de preuve, pas un diff pixel.

Ce qui est comparé sur les deux clients :

- la présence d’au moins un **titre** (h1/h2/h3 visibles) et un titre commun (sous-chaîne tolérée pour les libellés composés) ;
- la présence du **contenu principal** (`main`, `#main-content`, `[role=main]`, `#indexPage`, `.page`) ;
- la présence d’**actions** (boutons/liens visibles), pas leur nombre ;
- l’absence d’**écran blanc** (texte visible < 20 caractères sans image) ;
- l’absence d’**erreur console**, d’erreur de page ou de requête échouée, hors bruit d’environnement déclaré (SDK Cast bloqué, favicon, `ERR_CONNECTION_REFUSED` vers le `PublishedServerUrl` du conteneur) ;
- l’absence de placeholder explicite côté Sveltefin (`route-placeholder`, conteneur admin générique).

Ce qui n’est **pas** comparé : le texte exact (sauf au moins un titre commun), le nombre d’éléments, la mise en page, le pixel, les données dynamiques et l’ordre des appels API (le gate API et le harnais `login`/`home` couvrent la trace). Les états `vide` sont induits en vidant les réponses `/UserViews`, `/Items`, `Resume` et `NextUp` : ils vérifient qu’un état vide s’affiche sans planter, pas que la phrase soit identique.

Un état `vide` est joué sur les écrans de contenu (accueil, grilles, listes, recherche, activité, appareils, bibliothèques, journaux, plugins, tâches, utilisateurs) ; les routes d’un élément précis (détails, lecture, édition) n’ont pas d’état vide pertinent.

## Limites

- Live TV : aucun tuner ni fournisseur de guide sur le serveur de fixtures → les 5 routes Live TV sont **non-jouables**, pas passées par omission.
- Lecture : la référence exige une session de lecture pour `/lyrics` et `/video` et redirige vers `#/home` ; ces deux routes sont non-jouables, Sveltefin rend pourtant l’écran avec l’élément fourni.
- Wizard : seules les étapes du wizard sont séquentielles. Sur serveur froid, `/wizard/start` est comparable ; les étapes suivantes sont gardées par Sveltefin (redirection vers `#/wizard/start`) et non jouées comme URLs autonomes.
- Routes publiques : le client de référence est servi par la même origine que le serveur, qui est auto-découvert ; `/addserver`, `/selectserver`, `/forgotpassword` et `/forgotpasswordpin` passent derrière sa garde de session. `/login` est joué et passe.
- `/configurationpage` dépend d’une page de configuration de plugin exposée par le serveur ; aucune ne l’est dans les fixtures, donc non-jouable.
- Un seul viewport (1440×900) pour tenir le temps de run ; le harnais `login`/`home` couvre mobile et desktop.

## Vérification

```sh
node scripts/routes-report.mjs --check
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group public
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group user
node qa/parity/routes.mjs --host thomo@10.50.20.12 --group admin
```

