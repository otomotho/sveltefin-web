# Parité avec la référence

- Référence : `jellyfin/jellyfin-web@0a580ce8df89282dfd120b6d5efb8e106da23bd5` (`0a580ce`, 2026-10-26)
- Généré par `npm run parity:report` ; ne pas éditer à la main.
- Contrôle : `node scripts/parity-inventory.mjs --check` (échoue si un compte baisse).

## Comptes mesurés

| Catégorie | Compte | Attendu | Fichier |
| --- | --- | --- | --- |
| Routes | 68 | 68 | `parity/routes.json` |
| Membres API | 116 | 107 | `parity/api.json` |
| Plugins | 15 | 15 | `parity/plugins.json` |
| Locales | 108 | 109 | `parity/i18n.json` |
| Thèmes | 6 | 10 | `parity/themes.json` |

### Dérivation des routes

- Routes publiques : 5
- Routes utilisateur : 25
  - modern : 11
  - pages utilisateur : 5
  - legacy : 8
  - lecteur vidéo : 1
- Dashboard : 32
  - async : 28
  - legacy : 2
  - pages spéciales (éditeur de métadonnées, configuration de plugin) : 2
- Wizard : 6
- **Total : 68** (65 était une estimation ; l'inventaire fait foi)

---

## Routes

### Routes publiques (5)

| Chemin | Déclaration | Source | Issue | Statut | Note |
| --- | --- | --- | --- | --- | --- |
| `/addserver` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/public.ts:5 (+1) | #50 | non couvert | session/addServer/index |
| `/forgotpassword` | legacy/async, modern/async | src/apps/legacy/routes/asyncRoutes/public.ts:4 (+1) | #51 | non couvert | session/forgotPassword |
| `/forgotpasswordpin` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/public.ts:26 (+1) | #51 | non couvert | session/resetPassword/index |
| `/login` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/public.ts:19 (+1) | #51 | non couvert | session/login/index |
| `/selectserver` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/public.ts:12 (+1) | #50 | non couvert | session/selectServer/index |

### Routes utilisateur (25)

| Chemin | Déclaration | Source | Issue | Statut | Note |
| --- | --- | --- | --- | --- | --- |
| `/books` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:10 | #24 | non couvert | — |
| `/boxsets` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:12 | #25 | non couvert | — |
| `/details` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:5 (+1) | #28 | non couvert | itemDetails/index |
| `/home` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:90 (+1) | #19 | non couvert | home |
| `/homevideos` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:6 | #20 | non couvert | — |
| `/list` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:11 (+1) | #30 | non couvert | list |
| `/livetv` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:17 (+1) | #39 | non couvert | livetv/livetvsuggested |
| `/lyrics` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:23 (+1) | #48 | non couvert | lyrics |
| `/mixed` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:14 | #20 | non couvert | — |
| `/movies` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:96 (+1) | #20 | non couvert | movies/moviesrecommended |
| `/music` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:29 (+1) | #22 | non couvert | music/musicrecommended |
| `/musicvideos` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:11 | #23 | non couvert | — |
| `/mypreferencescontrols` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:35 (+1) | #46 | non couvert | user/controls/index |
| `/mypreferencesdisplay` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:41 (+1) | #46 | non couvert | user/display/index |
| `/mypreferenceshome` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:47 (+1) | #46 | non couvert | user/home/index |
| `/mypreferencesmenu` | legacy/async, modern/async | src/apps/legacy/routes/asyncRoutes/user.ts:4 (+1) | #46 | non couvert | user/settings |
| `/mypreferencesplayback` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:53 (+1) | #46 | non couvert | user/playback/index |
| `/mypreferencessubtitles` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:59 (+1) | #46 | non couvert | user/subtitles/index |
| `/playlists` | modern/async | src/apps/modern/routes/asyncRoutes/user.ts:13 | #26 | non couvert | — |
| `/queue` | legacy/legacy, modern/legacy | src/apps/legacy/routes/legacyRoutes/user.ts:81 (+1) | #47 | non couvert | playback/queue/index |
| `/quickconnect` | legacy/async, modern/async | src/apps/legacy/routes/asyncRoutes/user.ts:5 (+1) | #52 | non couvert | quickConnect |
| `/search` | legacy/async, modern/async | src/apps/legacy/routes/asyncRoutes/user.ts:6 (+1) | #27 | non couvert | search |
| `/tv` | legacy/legacy, modern/async | src/apps/legacy/routes/legacyRoutes/user.ts:65 (+1) | #21 | non couvert | shows/tvrecommended |
| `/userprofile` | legacy/async, modern/async | src/apps/legacy/routes/asyncRoutes/user.ts:7 (+1) | #45 | non couvert | user/userprofile |
| `/video` | legacy/legacy, modern/special | src/apps/legacy/routes/legacyRoutes/user.ts:71 (+1) | #37 | non couvert | playback/video/index |

### Dashboard (32)

| Chemin | Déclaration | Source | Issue | Statut | Note |
| --- | --- | --- | --- | --- | --- |
| `/configurationpage` | dashboard/special | src/apps/dashboard/routes/routes.tsx:15 | #28 | non couvert | — |
| `/dashboard` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:5 | #54 | non couvert | — |
| `/dashboard/activity` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:6 | #55 | non couvert | — |
| `/dashboard/backups` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:7 | #66 | non couvert | — |
| `/dashboard/branding` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:8 | #67 | non couvert | — |
| `/dashboard/devices` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:9 | #64 | non couvert | — |
| `/dashboard/keys` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:11 | #65 | non couvert | — |
| `/dashboard/libraries` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:12 | #57 | non couvert | — |
| `/dashboard/libraries/display` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:13 | #57 | non couvert | — |
| `/dashboard/libraries/metadata` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:14 | #57 | non couvert | — |
| `/dashboard/libraries/nfo` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:15 | #57 | non couvert | — |
| `/dashboard/livetv` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:16 | #69 | non couvert | — |
| `/dashboard/livetv/guide` | dashboard/legacy | src/apps/dashboard/routes/_legacyRoutes.ts:6 | #69 | non couvert | livetvguideprovider |
| `/dashboard/livetv/recordings` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:17 | #69 | non couvert | — |
| `/dashboard/livetv/tuner` | dashboard/legacy | src/apps/dashboard/routes/_legacyRoutes.ts:13 | #69 | non couvert | livetvtuner |
| `/dashboard/logs` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:18 | #62 | non couvert | — |
| `/dashboard/logs/:file` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:19 | #62 | non couvert | logs/file |
| `/dashboard/networking` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:20 | #63 | non couvert | — |
| `/dashboard/playback/resume` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:21 | #68 | non couvert | — |
| `/dashboard/playback/streaming` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:22 | #68 | non couvert | — |
| `/dashboard/playback/transcoding` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:23 | #68 | non couvert | — |
| `/dashboard/playback/trickplay` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:24 | #68 | non couvert | — |
| `/dashboard/plugins` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:25 | #60 | non couvert | — |
| `/dashboard/plugins/:pluginId` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:26 | #60 | non couvert | plugins/plugin |
| `/dashboard/plugins/repositories` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:27 | #60 | non couvert | — |
| `/dashboard/settings` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:10 | #54 | non couvert | — |
| `/dashboard/tasks` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:28 | #61 | non couvert | — |
| `/dashboard/tasks/:id` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:29 | #61 | non couvert | tasks/task |
| `/dashboard/users` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:30 | #56 | non couvert | — |
| `/dashboard/users/:userId/:tab` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:32 | #56 | non couvert | users/edit |
| `/dashboard/users/add` | dashboard/async | src/apps/dashboard/routes/_asyncRoutes.ts:31 | #56 | non couvert | — |
| `/metadata` | dashboard/special | src/apps/dashboard/routes/routes.tsx:14 | #59 | non couvert | — |

### Wizard (6)

| Chemin | Déclaration | Source | Issue | Statut | Note |
| --- | --- | --- | --- | --- | --- |
| `/wizard/finish` | wizard/legacy | src/apps/wizard/routes/routes.tsx:20 | #53 | non couvert | finish/index |
| `/wizard/library` | wizard/legacy | src/apps/wizard/routes/routes.tsx:28 | #53 | non couvert | library |
| `/wizard/remoteaccess` | wizard/legacy | src/apps/wizard/routes/routes.tsx:12 | #53 | non couvert | remote/index |
| `/wizard/settings` | wizard/legacy | src/apps/wizard/routes/routes.tsx:36 | #53 | non couvert | settings/index |
| `/wizard/start` | wizard/legacy | src/apps/wizard/routes/routes.tsx:44 | #53 | non couvert | start/index |
| `/wizard/user` | wizard/legacy | src/apps/wizard/routes/routes.tsx:52 | #53 | non couvert | user/index |

## Membres API

| Membre | Type | Appelants | Issue | Statut | Note |
| --- | --- | --- | --- | --- | --- |
| `_sdk` | property | 3 fichiers | #10 | non couvert | `src/lib/jellyfin-apiclient/ServerConnections.js` |
| `accessToken` | method | 9 fichiers | #12 | couvert | `src/apps/legacy/controllers/playback/video/index.js` |
| `ajax` | method | 16 fichiers | #10 | non couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `appName` | method | 1 fichier | #10 | non couvert | `src/utils/jellyfin-apiclient/compat.ts` |
| `appVersion` | method | 1 fichier | #10 | non couvert | `src/utils/jellyfin-apiclient/compat.ts` |
| `authenticateUserByName` | method | 1 fichier | #12 | couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `cancelLiveTvSeriesTimer` | method | 2 fichiers | #39 | couvert | `src/components/recordingcreator/recordingfields.js` |
| `cancelLiveTvTimer` | method | 1 fichier | #39 | couvert | `src/components/recordingcreator/recordinghelper.js` |
| `cancelPackageInstallation` | method | 1 fichier | #60 | non couvert | `src/serviceworker.js` |
| `createLiveTvSeriesTimer` | method | 1 fichier | #39 | couvert | `src/components/recordingcreator/recordinghelper.js` |
| `createLiveTvTimer` | method | 1 fichier | #39 | couvert | `src/components/recordingcreator/recordinghelper.js` |
| `createSyncPlayGroup` | method | 1 fichier | #41 | couvert | `src/plugins/syncPlay/ui/groupSelectionMenu.js` |
| `deleteItem` | method | 2 fichiers | #10 | couvert | `src/components/multiSelect/multiSelect.js` |
| `deleteItemImage` | method | 1 fichier | #10 | couvert | `src/components/imageeditor/imageeditor.js` |
| `deviceId` | method | 6 fichiers | #10 | couvert | `src/components/playback/playbackmanager.js` |
| `deviceName` | method | 1 fichier | #10 | non couvert | `src/utils/jellyfin-apiclient/compat.ts` |
| `downloadRemoteImage` | method | 1 fichier | #10 | couvert | `src/components/imageDownloader/imageDownloader.js` |
| `enableAutomaticBitrateDetection` | property | 1 fichier | #10 | non couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `enableAutomaticNetworking` | property | 1 fichier | #10 | non couvert | `src/lib/jellyfin-apiclient/ServerConnections.js` |
| `getAlbumArtists` | method | 1 fichier | #10 | non couvert | `src/scripts/itemsByName.js` |
| `getArtist` | method | 1 fichier | #10 | non couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getArtists` | method | 1 fichier | #10 | couvert | `src/apps/legacy/controllers/favorites.js` |
| `getAvailableRemoteImages` | method | 1 fichier | #10 | couvert | `src/components/imageDownloader/imageDownloader.js` |
| `getCountries` | method | 1 fichier | #10 | couvert | `src/apps/wizard/controllers/settings/index.js` |
| `getCultures` | method | 4 fichiers | #10 | couvert | `src/apps/wizard/controllers/settings/index.js` |
| `getCurrentUser` | method | 14 fichiers | #12 | couvert | `src/apps/legacy/controllers/hometab.js` |
| `getCurrentUserId` | method | 48 fichiers | #12 | non couvert | `src/apps/legacy/controllers/favorites.js` |
| `getDirectoryContents` | method | 1 fichier | #10 | couvert | `src/components/mediaLibraryCreator/mediaLibraryCreator.js` |
| `getEndpointInfo` | method | 2 fichiers | #10 | couvert | `src/components/playback/playbackmanager.js` |
| `getEpisodes` | method | 4 fichiers | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getFilters` | method | 1 fichier | #10 | non couvert | `src/components/filtermenu/filtermenu.js` |
| `getGenre` | method | 1 fichier | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getInstantMixFromItem` | method | 1 fichier | #10 | couvert | `src/components/playback/playbackmanager.js` |
| `getIntros` | method | 1 fichier | #10 | couvert | `src/components/playback/playbackmanager.js` |
| `getItem` | method | 19 fichiers | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getItemImageInfos` | method | 1 fichier | #10 | couvert | `src/components/imageeditor/imageeditor.js` |
| `getItems` | method | 9 fichiers | #10 | couvert | `src/apps/legacy/controllers/favorites.js` |
| `getJSON` | method | 13 fichiers | #10 | non couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `getLiveTvChannel` | method | 1 fichier | #39 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getLiveTvChannels` | method | 2 fichiers | #39 | couvert | `src/apps/legacy/controllers/livetv/livetvchannels.js` |
| `getLiveTvGuideInfo` | method | 1 fichier | #39 | couvert | `src/components/guide/guide.js` |
| `getLiveTvProgram` | method | 2 fichiers | #39 | couvert | `src/components/recordingcreator/recordingcreator.js` |
| `getLiveTvPrograms` | method | 3 fichiers | #39 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getLiveTvRecommendedPrograms` | method | 1 fichier | #39 | couvert | `src/apps/legacy/controllers/list.js` |
| `getLiveTvRecordings` | method | 1 fichier | #39 | couvert | `src/apps/legacy/controllers/list.js` |
| `getLiveTvSeriesTimer` | method | 3 fichiers | #39 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getLiveTvTimer` | method | 2 fichiers | #39 | couvert | `src/components/recordingcreator/recordingeditor.js` |
| `getLiveTvTimers` | method | 1 fichier | #39 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getLocalTrailers` | method | 2 fichiers | #10 | couvert | `src/components/playback/playbackmanager.js` |
| `getMaxBandwidth` | property | 1 fichier | #10 | non couvert | `src/lib/jellyfin-apiclient/ServerConnections.js` |
| `getMusicGenre` | method | 1 fichier | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getNamedConfiguration` | method | 1 fichier | #10 | couvert | `src/plugins/htmlVideoPlayer/plugin.js` |
| `getNewLiveTvTimerDefaults` | method | 2 fichiers | #39 | couvert | `src/components/recordingcreator/recordingcreator.js` |
| `getNextUpEpisodes` | method | 2 fichiers | #10 | non couvert | `src/apps/legacy/controllers/list.js` |
| `getPeople` | method | 1 fichier | #10 | non couvert | `src/apps/legacy/controllers/favorites.js` |
| `getPublicSystemInfo` | method | 1 fichier | #10 | couvert | `src/apps/wizard/controllers/start/index.js` |
| `getPublicUsers` | method | 1 fichier | #10 | non couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `getQuickConnect` | method | 1 fichier | #10 | non couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `getRemoteImageProviders` | method | 1 fichier | #10 | couvert | `src/components/imageeditor/imageeditor.js` |
| `getRootFolder` | method | 1 fichier | #10 | non couvert | `src/components/metadataEditor/metadataEditor.js` |
| `getSavedEndpointInfo` | method | 1 fichier | #10 | non couvert | `src/components/playback/playbackmanager.js` |
| `getScaledImageUrl` | method | 15 fichiers | #10 | non couvert | `src/apps/dashboard/features/sessions/utils/getNowPlayingImageUrl.ts` |
| `getSeasons` | method | 2 fichiers | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getServerTime` | method | 1 fichier | #10 | non couvert | `src/plugins/syncPlay/core/timeSync/TimeSyncServer.js` |
| `getSessions` | method | 3 fichiers | #10 | couvert | `src/components/playerstats/playerstats.js` |
| `getSimilarItems` | method | 1 fichier | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getSyncPlayGroups` | method | 1 fichier | #41 | couvert | `src/plugins/syncPlay/ui/groupSelectionMenu.js` |
| `getSystemInfo` | method | 1 fichier | #10 | couvert | `src/components/playbackSettings/playbackSettings.js` |
| `getUrl` | method | 25 fichiers | #10 | non couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `getUser` | method | 5 fichiers | #10 | couvert | `src/components/displaySettings/displaySettings.js` |
| `getUserImageUrl` | method | 2 fichiers | #45 | couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `handleMessageReceived` | method | 1 fichier | #10 | non couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `joinSyncPlayGroup` | method | 1 fichier | #41 | couvert | `src/plugins/syncPlay/ui/groupSelectionMenu.js` |
| `leaveSyncPlayGroup` | method | 1 fichier | #41 | couvert | `src/plugins/syncPlay/ui/groupSelectionMenu.js` |
| `logout` | method | 1 fichier | #12 | couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `manualAddressOnly` | property | 2 fichiers | #10 | non couvert | `src/lib/jellyfin-apiclient/ServerConnections.js` |
| `markPlayed` | method | 2 fichiers | #43 | non couvert | `src/components/multiSelect/multiSelect.js` |
| `markUnplayed` | method | 2 fichiers | #43 | non couvert | `src/components/multiSelect/multiSelect.js` |
| `normalizeImageOptions` | property | 1 fichier | #10 | non couvert | `src/lib/jellyfin-apiclient/ServerConnections.js` |
| `onAuthenticated` | property | 1 fichier | #12 | non couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `quickConnect` | method | 1 fichier | #10 | non couvert | `src/apps/legacy/controllers/session/login/index.js` |
| `refreshItem` | method | 1 fichier | #10 | couvert | `src/components/refreshdialog/refreshdialog.js` |
| `reportCapabilities` | method | 1 fichier | #10 | couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `requestSyncPlayBuffering` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/PlaybackCore.js` |
| `requestSyncPlayMovePlaylistItem` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayNextItem` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayPause` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayPreviousItem` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayQueue` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayReady` | method | 2 fichiers | #41 | non couvert | `src/plugins/syncPlay/core/PlaybackCore.js` |
| `requestSyncPlayRemoveFromPlaylist` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlaySeek` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlaySetIgnoreWait` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Manager.js` |
| `requestSyncPlaySetNewQueue` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlaySetPlaylistItem` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlaySetRepeatMode` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlaySetShuffleMode` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `requestSyncPlayUnpause` | method | 1 fichier | #41 | non couvert | `src/plugins/syncPlay/core/Controller.js` |
| `restartServer` | method | 1 fichier | #10 | couvert | `src/serviceworker.js` |
| `sendCommand` | method | 1 fichier | #10 | couvert | `src/plugins/sessionPlayer/plugin.js` |
| `sendPlayCommand` | method | 1 fichier | #36 | couvert | `src/plugins/sessionPlayer/plugin.js` |
| `sendPlayStateCommand` | method | 1 fichier | #36 | couvert | `src/plugins/sessionPlayer/plugin.js` |
| `serverAddress` | method | 6 fichiers | #10 | couvert | `src/components/ConnectionRequired.tsx` |
| `serverId` | method | 26 fichiers | #10 | couvert | `src/apps/legacy/controllers/favorites.js` |
| `serverInfo` | method | 8 fichiers | #10 | non couvert | `src/components/itemContextMenu.js` |
| `serverVersion` | method | 1 fichier | #10 | non couvert | `src/plugins/chromecastPlayer/plugin.js` |
| `setAuthenticationInfo` | method | 1 fichier | #12 | non couvert | `src/lib/jellyfin-apiclient/connectionManager.js` |
| `stopActiveEncodings` | method | 1 fichier | #36 | couvert | `src/components/playback/playbackmanager.js` |
| `subscribe` | method | 7 fichiers | #10 | couvert | `src/apps/legacy/controllers/itemDetails/index.js` |
| `updateFavoriteStatus` | method | 2 fichiers | #43 | non couvert | `src/components/userdatabuttons/userdatabuttons.js` |
| `updateItem` | method | 1 fichier | #10 | couvert | `src/components/metadataEditor/metadataEditor.js` |
| `updateItemImageIndex` | method | 1 fichier | #10 | couvert | `src/components/imageeditor/imageeditor.js` |
| `updateLiveTvSeriesTimer` | method | 1 fichier | #39 | couvert | `src/components/recordingcreator/seriesrecordingeditor.js` |
| `updateLiveTvTimer` | method | 1 fichier | #39 | couvert | `src/components/recordingcreator/recordingeditor.js` |
| `updateUserConfiguration` | method | 4 fichiers | #46 | couvert | `src/components/displaySettings/displaySettings.js` |
| `updateUserPolicy` | method | 1 fichier | #46 | couvert | `src/apps/dashboard/features/users/components/ParentalControl.tsx` |

Les 116 membres distincts comptent 109 méthodes appelées et 7 propriétés/accesseurs (`_sdk`, `enableAutomaticBitrateDetection`, `enableAutomaticNetworking`, `getMaxBandwidth`, `manualAddressOnly`, `normalizeImageOptions`, `onAuthenticated`).

## Plugins client

| Plugin | Type | Source | Issue | Statut |
| --- | --- | --- | --- | --- |
| `backdropscreensaver` | screensaver | `src/plugins/backdropScreensaver/plugin.js` | #42 | non couvert |
| `bookplayer` | mediaplayer | `src/plugins/bookPlayer/plugin.js` | #24 | non couvert |
| `chromecast` | mediaplayer | `src/plugins/chromecastPlayer/plugin.js` | #40 | non couvert |
| `comicsplayer` | mediaplayer | `src/plugins/comicsPlayer/plugin.js` | #24 | non couvert |
| `expirementalplaybackwarnings` | preplayintercept | `src/plugins/experimentalWarnings/plugin.js` | #72 | non couvert |
| `htmlaudioplayer` | mediaplayer | `src/plugins/htmlAudioPlayer/plugin.js` | #38 | non couvert |
| `htmlvideoplayer` | mediaplayer | `src/plugins/htmlVideoPlayer/plugin.js` | #37 | non couvert |
| `logoscreensaver` | screensaver | `src/plugins/logoScreensaver/plugin.js` | #42 | non couvert |
| `pdfplayer` | mediaplayer | `src/plugins/pdfPlayer/plugin.js` | #24 | non couvert |
| `photoplayer` | mediaplayer | `src/plugins/photoPlayer/plugin.js` | #72 | non couvert |
| `playaccessvalidation` | preplayintercept | `src/plugins/playAccessValidation/plugin.js` | #42 | non couvert |
| `remoteplayer` | mediaplayer | `src/plugins/sessionPlayer/plugin.js` | #40 | non couvert |
| `still-watching` | preplayintercept | `src/plugins/stillWatching/plugin.ts` | #42 | non couvert |
| `syncplay` | syncplay | `src/plugins/syncPlay/plugin.ts` | #41 | non couvert |
| `youtubeplayer` | mediaplayer | `src/plugins/youtubePlayer/plugin.js` | #37 | non couvert |

## Locales

| Locale | Fichier | Issue | Statut |
| --- | --- | --- | --- |
| `ab` | `src/strings/ab.json` | #15 | non couvert |
| `af` | `src/strings/af.json` | #15 | non couvert |
| `ar` | `src/strings/ar.json` | #15 | non couvert |
| `ar_SA` | `src/strings/ar_SA.json` | #15 | non couvert |
| `as` | `src/strings/as.json` | #15 | non couvert |
| `az` | `src/strings/az.json` | #15 | non couvert |
| `be-by` | `src/strings/be-by.json` | #15 | non couvert |
| `bg-bg` | `src/strings/bg-bg.json` | #15 | non couvert |
| `bn` | `src/strings/bn.json` | #15 | non couvert |
| `bn_BD` | `src/strings/bn_BD.json` | #15 | non couvert |
| `br` | `src/strings/br.json` | #15 | non couvert |
| `bs` | `src/strings/bs.json` | #15 | non couvert |
| `ca` | `src/strings/ca.json` | #15 | non couvert |
| `ch` | `src/strings/ch.json` | #15 | non couvert |
| `ckb` | `src/strings/ckb.json` | #15 | non couvert |
| `cs` | `src/strings/cs.json` | #15 | non couvert |
| `cy` | `src/strings/cy.json` | #15 | non couvert |
| `da` | `src/strings/da.json` | #15 | non couvert |
| `de` | `src/strings/de.json` | #15 | non couvert |
| `dv` | `src/strings/dv.json` | #15 | non couvert |
| `el` | `src/strings/el.json` | #15 | non couvert |
| `en_US` | `src/strings/en_US.json` | #15 | non couvert |
| `en-gb` | `src/strings/en-gb.json` | #15 | non couvert |
| `en-us` | `src/strings/en-us.json` | #15 | non couvert |
| `eo` | `src/strings/eo.json` | #15 | non couvert |
| `es` | `src/strings/es.json` | #15 | non couvert |
| `es_419` | `src/strings/es_419.json` | #15 | non couvert |
| `es_DO` | `src/strings/es_DO.json` | #15 | non couvert |
| `es-ar` | `src/strings/es-ar.json` | #15 | non couvert |
| `es-mx` | `src/strings/es-mx.json` | #15 | non couvert |
| `et` | `src/strings/et.json` | #15 | non couvert |
| `eu` | `src/strings/eu.json` | #15 | non couvert |
| `fa` | `src/strings/fa.json` | #15 | non couvert |
| `fi` | `src/strings/fi.json` | #15 | non couvert |
| `fil` | `src/strings/fil.json` | #15 | non couvert |
| `fo` | `src/strings/fo.json` | #15 | non couvert |
| `fr` | `src/strings/fr.json` | #15 | non couvert |
| `fr-ca` | `src/strings/fr-ca.json` | #15 | non couvert |
| `ga` | `src/strings/ga.json` | #15 | non couvert |
| `gl` | `src/strings/gl.json` | #15 | non couvert |
| `gsw` | `src/strings/gsw.json` | #15 | non couvert |
| `gu` | `src/strings/gu.json` | #15 | non couvert |
| `he` | `src/strings/he.json` | #15 | non couvert |
| `he_IL` | `src/strings/he_IL.json` | #15 | non couvert |
| `hi-in` | `src/strings/hi-in.json` | #15 | non couvert |
| `hr` | `src/strings/hr.json` | #15 | non couvert |
| `ht` | `src/strings/ht.json` | #15 | non couvert |
| `hu` | `src/strings/hu.json` | #15 | non couvert |
| `hy` | `src/strings/hy.json` | #15 | non couvert |
| `id` | `src/strings/id.json` | #15 | non couvert |
| `is-is` | `src/strings/is-is.json` | #15 | non couvert |
| `it` | `src/strings/it.json` | #15 | non couvert |
| `ja` | `src/strings/ja.json` | #15 | non couvert |
| `jbo` | `src/strings/jbo.json` | #15 | non couvert |
| `ka` | `src/strings/ka.json` | #15 | non couvert |
| `kab` | `src/strings/kab.json` | #15 | non couvert |
| `kk` | `src/strings/kk.json` | #15 | non couvert |
| `kn` | `src/strings/kn.json` | #15 | non couvert |
| `ko` | `src/strings/ko.json` | #15 | non couvert |
| `kw` | `src/strings/kw.json` | #15 | non couvert |
| `ky` | `src/strings/ky.json` | #15 | non couvert |
| `lb` | `src/strings/lb.json` | #15 | non couvert |
| `lt-lt` | `src/strings/lt-lt.json` | #15 | non couvert |
| `lv` | `src/strings/lv.json` | #15 | non couvert |
| `mg` | `src/strings/mg.json` | #15 | non couvert |
| `mi` | `src/strings/mi.json` | #15 | non couvert |
| `mk` | `src/strings/mk.json` | #15 | non couvert |
| `ml` | `src/strings/ml.json` | #15 | non couvert |
| `mn` | `src/strings/mn.json` | #15 | non couvert |
| `mr` | `src/strings/mr.json` | #15 | non couvert |
| `ms` | `src/strings/ms.json` | #15 | non couvert |
| `mt` | `src/strings/mt.json` | #15 | non couvert |
| `my` | `src/strings/my.json` | #15 | non couvert |
| `nb` | `src/strings/nb.json` | #15 | non couvert |
| `nds` | `src/strings/nds.json` | #15 | non couvert |
| `ne` | `src/strings/ne.json` | #15 | non couvert |
| `nl` | `src/strings/nl.json` | #15 | non couvert |
| `nn` | `src/strings/nn.json` | #15 | non couvert |
| `oc` | `src/strings/oc.json` | #15 | non couvert |
| `pa` | `src/strings/pa.json` | #15 | non couvert |
| `pl` | `src/strings/pl.json` | #15 | non couvert |
| `pr` | `src/strings/pr.json` | #15 | non couvert |
| `pt` | `src/strings/pt.json` | #15 | non couvert |
| `pt-br` | `src/strings/pt-br.json` | #15 | non couvert |
| `pt-pt` | `src/strings/pt-pt.json` | #15 | non couvert |
| `ro` | `src/strings/ro.json` | #15 | non couvert |
| `ru` | `src/strings/ru.json` | #15 | non couvert |
| `si` | `src/strings/si.json` | #15 | non couvert |
| `sk` | `src/strings/sk.json` | #15 | non couvert |
| `sl-si` | `src/strings/sl-si.json` | #15 | non couvert |
| `so` | `src/strings/so.json` | #15 | non couvert |
| `sq` | `src/strings/sq.json` | #15 | non couvert |
| `sr` | `src/strings/sr.json` | #15 | non couvert |
| `sv` | `src/strings/sv.json` | #15 | non couvert |
| `sw` | `src/strings/sw.json` | #15 | non couvert |
| `ta` | `src/strings/ta.json` | #15 | non couvert |
| `te` | `src/strings/te.json` | #15 | non couvert |
| `th` | `src/strings/th.json` | #15 | non couvert |
| `tr` | `src/strings/tr.json` | #15 | non couvert |
| `ug` | `src/strings/ug.json` | #15 | non couvert |
| `uk` | `src/strings/uk.json` | #15 | non couvert |
| `ur_PK` | `src/strings/ur_PK.json` | #15 | non couvert |
| `uz` | `src/strings/uz.json` | #15 | non couvert |
| `vi` | `src/strings/vi.json` | #15 | non couvert |
| `zh-cn` | `src/strings/zh-cn.json` | #15 | non couvert |
| `zh-hk` | `src/strings/zh-hk.json` | #15 | non couvert |
| `zh-tw` | `src/strings/zh-tw.json` | #15 | non couvert |
| `zu` | `src/strings/zu.json` | #15 | non couvert |

## Thèmes

| Thème | Nom | Défaut | Issue | Statut |
| --- | --- | --- | --- | --- |
| `appletv` | Apple TV | — | #14 | couvert |
| `blueradiance` | Blue Radiance | — | #14 | couvert |
| `dark` | Dark | oui | #14 | couvert |
| `light` | Light | — | #14 | couvert |
| `purplehaze` | Purple Haze | — | #14 | couvert |
| `wmc` | WMC | — | #14 | couvert |
