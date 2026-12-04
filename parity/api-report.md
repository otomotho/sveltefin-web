# Contrat API — gate M8

Généré par `node scripts/api-report.mjs` depuis `parity/api.json` (108 entrées) et `parity/api-catalog.json`. Ne pas éditer à la main.

## Chiffre réel

- **79/108 exercées contre le serveur jetable** (méthode, chemin, query, corps et DTO assertés) ;
- 17/108 locales : pas d'appel HTTP par conception, assertion sur notre équivalent réel ;
- 12/108 non-exerçables : raison mesurée sur le serveur jetable.

Ce n'est donc pas un « 108/108 » : 79 méthodes sont prouvées par une requête réelle, 17 par une assertion locale et 12 sont justifiées.

## Méthodes

| # | Membre | Type | Statut | Endpoint / raison | Test |
| ---: | --- | --- | --- | --- | --- |
| 1 | `_sdk` | property | **locale** | le SDK reste interne à client.ts ; les écrans passent par les domaines typés (règle ESLint) | `contract.ts#_sdk` |
| 2 | `accessToken` | method | **exercée** | `GET /Users/Me` | `contract.ts#accessToken` |
| 3 | `ajax` | method | **locale** | remplacé par run() typé ; aucune échappatoire HTTP brute dans la façade | `contract.ts#ajax` |
| 4 | `appName` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#appName` |
| 5 | `appVersion` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#appVersion` |
| 6 | `cancelLiveTvSeriesTimer` | method | **non-exerçable** | serveur sans tuner : 0 chaîne, 0 minuteur de série (mesuré par sonde) | — (justifié) |
| 7 | `cancelLiveTvTimer` | method | **non-exerçable** | serveur sans tuner : 0 chaîne, 0 minuteur (mesuré par sonde) | — (justifié) |
| 8 | `createLiveTvSeriesTimer` | method | **non-exerçable** | serveur sans tuner : aucun programme à planifier (mesuré par sonde) | — (justifié) |
| 9 | `createLiveTvTimer` | method | **non-exerçable** | serveur sans tuner : aucun programme à planifier (mesuré par sonde) | — (justifié) |
| 10 | `createSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/New` | `contract.ts#createSyncPlayGroup` |
| 11 | `deleteItem` | method | **exercée** | `DELETE /Items/{id}` | `contract.ts#deleteItem` |
| 12 | `deleteItemImage` | method | **exercée** | `DELETE /Items/{id}/Images/{type}[/{index}]` | `contract.ts#deleteItemImage` |
| 13 | `deviceId` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#deviceId` |
| 14 | `deviceName` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#deviceName` |
| 15 | `downloadRemoteImage` | method | **exercée** | `POST /Items/{id}/RemoteImages/Download` | `contract.ts#downloadRemoteImage` |
| 16 | `enableAutomaticBitrateDetection` | property | **locale** | réglage local (src/lib/playback/quality.ts), pas un appel HTTP | `contract.ts#enableAutomaticBitrateDetection` |
| 17 | `enableAutomaticNetworking` | property | **locale** | la couche connexion ne sonde pas le réseau ; choix manuel (divergence assumée) | `contract.ts#enableAutomaticNetworking` |
| 18 | `getAvailableRemoteImages` | method | **exercée** | `GET /Items/{id}/RemoteImages` | `contract.ts#getAvailableRemoteImages` |
| 19 | `getCountries` | method | **exercée** | `GET /Localization/Countries` | `contract.ts#getCountries` |
| 20 | `getCultures` | method | **exercée** | `GET /Localization/Cultures` | `contract.ts#getCultures` |
| 21 | `getCurrentUser` | method | **exercée** | `GET /Users/Me` | `contract.ts#getCurrentUser` |
| 22 | `getCurrentUserId` | method | **exercée** | `GET /Users/Me` | `contract.ts#getCurrentUserId` |
| 23 | `getDirectoryContents` | method | **exercée** | `GET /Items?parentId=&recursive=false` | `contract.ts#getDirectoryContents` |
| 24 | `getEndpointInfo` | method | **exercée** | `GET /System/Endpoint` | `contract.ts#getEndpointInfo` |
| 25 | `getEpisodes` | method | **exercée** | `GET /Shows/{id}/Episodes` | `contract.ts#getEpisodes` |
| 26 | `getFilters` | method | **exercée** | `GET /Items/Filters` | `contract.ts#getFilters` |
| 27 | `getGenre` | method | **exercée** | `GET /Genres/{name}` | `contract.ts#getGenre` |
| 28 | `getGenres` | method | **exercée** | `GET /Genres` | `contract.ts#getGenres` |
| 29 | `getInstantMixFromItem` | method | **exercée** | `GET /Items/{id}/InstantMix` | `contract.ts#getInstantMixFromItem` |
| 30 | `getIntros` | method | **exercée** | `GET /Items/{id}/Intros` | `contract.ts#getIntros` |
| 31 | `getItem` | method | **exercée** | `GET /Items/{id}` | `contract.ts#getItem` |
| 32 | `getItemImageInfos` | method | **exercée** | `GET /Items/{id}/Images` | `contract.ts#getItemImageInfos` |
| 33 | `getItems` | method | **exercée** | `GET /Items` | `contract.ts#getItems` |
| 34 | `getJSON` | method | **locale** | remplacé par les méthodes typées ; run() est le seul point HTTP | `contract.ts#getJSON` |
| 35 | `getLiveTvChannel` | method | **non-exerçable** | serveur sans tuner : 0 chaîne (mesuré par sonde) | — (justifié) |
| 36 | `getLiveTvChannels` | method | **exercée** | `GET /LiveTv/Channels` | `contract.ts#getLiveTvChannels` |
| 37 | `getLiveTvGuideInfo` | method | **exercée** | `GET /LiveTv/GuideInfo` | `contract.ts#getLiveTvGuideInfo` |
| 38 | `getLiveTvProgram` | method | **non-exerçable** | serveur sans tuner : 0 programme (mesuré par sonde) | — (justifié) |
| 39 | `getLiveTvPrograms` | method | **exercée** | `GET /LiveTv/Programs` | `contract.ts#getLiveTvPrograms` |
| 40 | `getLiveTvRecommendedPrograms` | method | **exercée** | `GET /LiveTv/Programs/Recommended` | `contract.ts#getLiveTvRecommendedPrograms` |
| 41 | `getLiveTvRecordings` | method | **exercée** | `GET /LiveTv/Recordings` | `contract.ts#getLiveTvRecordings` |
| 42 | `getLiveTvSeriesTimer` | method | **non-exerçable** | serveur sans tuner : aucun minuteur de série (mesuré par sonde) | — (justifié) |
| 43 | `getLiveTvTimer` | method | **non-exerçable** | serveur sans tuner : aucun minuteur (mesuré par sonde) | — (justifié) |
| 44 | `getLiveTvTimers` | method | **exercée** | `GET /LiveTv/Timers` | `contract.ts#getLiveTvTimers` |
| 45 | `getLocalTrailers` | method | **exercée** | `GET /Items/{id}/LocalTrailers` | `contract.ts#getLocalTrailers` |
| 46 | `getMaxBandwidth` | property | **locale** | calcul local depuis la Network Information API (src/lib/playback/bitrate.ts) | `contract.ts#getMaxBandwidth` |
| 47 | `getMusicGenre` | method | **non-exerçable** | médiathèque de fixtures sans genre musical (mesuré par sonde) | — (justifié) |
| 48 | `getNamedConfiguration` | method | **exercée** | `GET /System/Configuration/{key}` | `contract.ts#getNamedConfiguration` |
| 49 | `getNewLiveTvTimerDefaults` | method | **exercée** | `GET /LiveTv/Timers/Defaults` | `contract.ts#getNewLiveTvTimerDefaults` |
| 50 | `getNextUpEpisodes` | method | **exercée** | `GET /Shows/NextUp` | `contract.ts#getNextUpEpisodes` |
| 51 | `getPeople` | method | **exercée** | `GET /Persons` | `contract.ts#getPeople` |
| 52 | `getPerson` | method | **exercée** | `GET /Persons/{name}` | `contract.ts#getPerson` |
| 53 | `getPublicSystemInfo` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#getPublicSystemInfo` |
| 54 | `getRecordingFolders` | method | **exercée** | `GET /LiveTv/Recordings/Folders` | `contract.ts#getRecordingFolders` |
| 55 | `getRemoteImageProviders` | method | **exercée** | `GET /Items/{id}/RemoteImages/Providers` | `contract.ts#getRemoteImageProviders` |
| 56 | `getSavedEndpointInfo` | method | **locale** | notre couche conserve l’URL de base, pas un EndPointInfo cacheté (divergence assumée) | `contract.ts#getSavedEndpointInfo` |
| 57 | `getScaledImageUrl` | method | **locale** | helper local src/lib/ui/media-card/image.ts (vérifié par un GET réel) | `contract.ts#getScaledImageUrl` |
| 58 | `getSeasons` | method | **exercée** | `GET /Shows/{id}/Seasons` | `contract.ts#getSeasons` |
| 59 | `getServerTime` | method | **exercée** | `GET /GetUtcTime` | `contract.ts#getServerTime` |
| 60 | `getSessions` | method | **exercée** | `GET /Sessions` | `contract.ts#getSessions` |
| 61 | `getSimilarItems` | method | **exercée** | `GET /Items/{id}/Similar` | `contract.ts#getSimilarItems` |
| 62 | `getStudios` | method | **exercée** | `GET /Studios` | `contract.ts#getStudios` |
| 63 | `getSyncPlayGroups` | method | **exercée** | `GET /SyncPlay/List` | `contract.ts#getSyncPlayGroups` |
| 64 | `getSystemInfo` | method | **exercée** | `GET /System/Info` | `contract.ts#getSystemInfo` |
| 65 | `getUrl` | method | **locale** | remplacé par baseUrl + helpers typés | `contract.ts#getUrl` |
| 66 | `getUser` | method | **exercée** | `GET /Users/{id}` | `contract.ts#getUser` |
| 67 | `getUserImageUrl` | method | **locale** | helper local src/lib/api/domains/users.ts (vérifié par un GET réel) | `contract.ts#getUserImageUrl` |
| 68 | `handleMessageReceived` | method | **locale** | traité par subscribeSyncPlay (SDK) ; pas de handler public séparé | `contract.ts#handleMessageReceived` |
| 69 | `joinSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/Join` | `contract.ts#joinSyncPlayGroup` |
| 70 | `leaveSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/Leave` | `contract.ts#leaveSyncPlayGroup` |
| 71 | `logout` | method | **exercée** | `POST /Sessions/Logout` | `contract.ts#logout` |
| 72 | `manualAddressOnly` | property | **locale** | réglage local de la couche connexion (src/lib/connection/web-config.ts) | `contract.ts#manualAddressOnly` |
| 73 | `markPlayed` | method | **exercée** | `POST /UserPlayedItems/{id}` | `contract.ts#markPlayed` |
| 74 | `markUnplayed` | method | **exercée** | `DELETE /UserPlayedItems/{id}` | `contract.ts#markUnplayed` |
| 75 | `normalizeImageOptions` | property | **locale** | helper local imageUrlFor (fillWidth/fillHeight/quality/tag/api_key) | `contract.ts#normalizeImageOptions` |
| 76 | `onAuthenticated` | method | **locale** | remplacé par le résultat d’authenticate() consommé par les stores | `contract.ts#onAuthenticated` |
| 77 | `refreshItem` | method | **exercée** | `POST /Items/{id}/Refresh` | `contract.ts#refreshItem` |
| 78 | `reportCapabilities` | method | **exercée** | `POST /Sessions/Capabilities/Full` | `contract.ts#reportCapabilities` |
| 79 | `requestSyncPlayBuffering` | method | **exercée** | `POST /SyncPlay/Buffering` | `contract.ts#requestSyncPlayBuffering` |
| 80 | `requestSyncPlayMovePlaylistItem` | method | **exercée** | `POST /SyncPlay/MovePlaylistItem` | `contract.ts#requestSyncPlayMovePlaylistItem` |
| 81 | `requestSyncPlayNextItem` | method | **exercée** | `POST /SyncPlay/NextItem` | `contract.ts#requestSyncPlayNextItem` |
| 82 | `requestSyncPlayPause` | method | **exercée** | `POST /SyncPlay/Pause` | `contract.ts#requestSyncPlayPause` |
| 83 | `requestSyncPlayPreviousItem` | method | **exercée** | `POST /SyncPlay/PreviousItem` | `contract.ts#requestSyncPlayPreviousItem` |
| 84 | `requestSyncPlayQueue` | method | **exercée** | `POST /SyncPlay/Queue` | `contract.ts#requestSyncPlayQueue` |
| 85 | `requestSyncPlayReady` | method | **exercée** | `POST /SyncPlay/Ready` | `contract.ts#requestSyncPlayReady` |
| 86 | `requestSyncPlayRemoveFromPlaylist` | method | **exercée** | `POST /SyncPlay/RemoveFromPlaylist` | `contract.ts#requestSyncPlayRemoveFromPlaylist` |
| 87 | `requestSyncPlaySeek` | method | **exercée** | `POST /SyncPlay/Seek` | `contract.ts#requestSyncPlaySeek` |
| 88 | `requestSyncPlaySetIgnoreWait` | method | **exercée** | `POST /SyncPlay/SetIgnoreWait` | `contract.ts#requestSyncPlaySetIgnoreWait` |
| 89 | `requestSyncPlaySetNewQueue` | method | **exercée** | `POST /SyncPlay/SetNewQueue` | `contract.ts#requestSyncPlaySetNewQueue` |
| 90 | `requestSyncPlaySetPlaylistItem` | method | **exercée** | `POST /SyncPlay/SetPlaylistItem` | `contract.ts#requestSyncPlaySetPlaylistItem` |
| 91 | `requestSyncPlaySetRepeatMode` | method | **exercée** | `POST /SyncPlay/SetRepeatMode` | `contract.ts#requestSyncPlaySetRepeatMode` |
| 92 | `requestSyncPlaySetShuffleMode` | method | **exercée** | `POST /SyncPlay/SetShuffleMode` | `contract.ts#requestSyncPlaySetShuffleMode` |
| 93 | `requestSyncPlayUnpause` | method | **exercée** | `POST /SyncPlay/Unpause` | `contract.ts#requestSyncPlayUnpause` |
| 94 | `sendCommand` | method | **exercée** | `POST /Sessions/{id}/Command` | `contract.ts#sendCommand` |
| 95 | `sendPlayCommand` | method | **exercée** | `POST /Sessions/{id}/Playing` | `contract.ts#sendPlayCommand` |
| 96 | `sendPlayStateCommand` | method | **exercée** | `POST /Sessions/{id}/Playing/{command}` | `contract.ts#sendPlayStateCommand` |
| 97 | `serverAddress` | method | **locale** | exposée par client.baseUrl (pas d’accesseur séparé) | `contract.ts#serverAddress` |
| 98 | `serverId` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#serverId` |
| 99 | `serverInfo` | method | **exercée** | `GET /System/Info` | `contract.ts#serverInfo` |
| 100 | `serverVersion` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#serverVersion` |
| 101 | `setAuthenticationInfo` | method | **locale** | client.setAccessToken(), vérifié par un appel authentifié réel | `contract.ts#setAuthenticationInfo` |
| 102 | `stopActiveEncodings` | method | **non-exerçable** | aucun encodage actif sur le serveur jetable : DELETE renvoie 400 (mesuré par sonde) | — (justifié) |
| 103 | `subscribe` | method | **locale** | subscribeSyncPlay ouvre le WebSocket /socket réel et se désabonne | `contract.ts#subscribe` |
| 104 | `updateFavoriteStatus` | method | **exercée** | `POST|DELETE /UserFavoriteItems/{id}` | `contract.ts#updateFavoriteStatus` |
| 105 | `updateItemImageIndex` | method | **exercée** | `POST /Items/{id}/Images/{type}/{index}/Index` | `contract.ts#updateItemImageIndex` |
| 106 | `updateLiveTvSeriesTimer` | method | **non-exerçable** | serveur sans tuner : aucun minuteur de série (mesuré par sonde) | — (justifié) |
| 107 | `updateLiveTvTimer` | method | **non-exerçable** | serveur sans tuner : aucun minuteur (mesuré par sonde) | — (justifié) |
| 108 | `updateUserConfiguration` | method | **exercée** | `POST /Users/Configuration` | `contract.ts#updateUserConfiguration` |

## Non-exerçables (justifiées)

- `cancelLiveTvSeriesTimer` — serveur sans tuner : 0 chaîne, 0 minuteur de série (mesuré par sonde)
- `cancelLiveTvTimer` — serveur sans tuner : 0 chaîne, 0 minuteur (mesuré par sonde)
- `createLiveTvSeriesTimer` — serveur sans tuner : aucun programme à planifier (mesuré par sonde)
- `createLiveTvTimer` — serveur sans tuner : aucun programme à planifier (mesuré par sonde)
- `getLiveTvChannel` — serveur sans tuner : 0 chaîne (mesuré par sonde)
- `getLiveTvProgram` — serveur sans tuner : 0 programme (mesuré par sonde)
- `getLiveTvSeriesTimer` — serveur sans tuner : aucun minuteur de série (mesuré par sonde)
- `getLiveTvTimer` — serveur sans tuner : aucun minuteur (mesuré par sonde)
- `getMusicGenre` — médiathèque de fixtures sans genre musical (mesuré par sonde)
- `stopActiveEncodings` — aucun encodage actif sur le serveur jetable : DELETE renvoie 400 (mesuré par sonde)
- `updateLiveTvSeriesTimer` — serveur sans tuner : aucun minuteur de série (mesuré par sonde)
- `updateLiveTvTimer` — serveur sans tuner : aucun minuteur (mesuré par sonde)

## Extensions additives (hors parité)

154 méthodes de notre client n'ont pas d'équivalent dans les 108 de la référence. Elles sont assumées (M4/M6/M7) et ne comptent pas dans le gate.

| Méthode | Domaine |
| --- | --- |
| `addListingProvider` | livestream |
| `addMediaPath` | libraries |
| `addToCollection` | collections |
| `addToPlaylist` | playlists |
| `addTunerHost` | livestream |
| `addVirtualFolder` | libraries |
| `applySearchCriteria` | items |
| `authenticate` | client |
| `authorizeQuickConnect` | client |
| `completeStartup` | startup |
| `createBackup` | system |
| `createKey` | keys |
| `createPlaylist` | playlists |
| `createUser` | users |
| `deleteDevice` | devices |
| `deleteListingProvider` | livestream |
| `deletePlaylist` | playlists |
| `deleteSplashscreen` | branding |
| `deleteTunerHost` | livestream |
| `deleteUser` | users |
| `deleteUserImage` | users |
| `disablePlugin` | plugins |
| `discoverTuners` | livestream |
| `downloadLogFile` | logs |
| `enablePlugin` | plugins |
| `getAlbums` | music |
| `getArtists` | music |
| `getAuthProviders` | users |
| `getBitrateTestBytes` | playback |
| `getBookFile` | items |
| `getBrandingOptions` | branding |
| `getChannelMappingOptions` | livestream |
| `getChannels` | libraries |
| `getCollections` | collections |
| `getConfiguration` | system |
| `getConfigurationPages` | plugins |
| `getDefaultListingProvider` | livestream |
| `getDevices` | devices |
| `getDisplayPreferences` | users |
| `getGroupingOptions` | items |
| `getInstantMix` | music |
| `getItemAncestors` | items |
| `getItemCounts` | libraries |
| `getKeys` | keys |
| `getLatestMedia` | items |
| `getLibraryOptionsInfo` | libraries |
| `getLineups` | livestream |
| `getLiveTvSeriesTimers` | livestream |
| `getLocalizationOptions` | localization |
| `getLogEntries` | logs |
| `getLogFile` | logs |
| `getLyrics` | playback |
| `getMediaFolders` | libraries |
| `getMetadataEditorInfo` | items |
| `getNetworkConfiguration` | networking |
| `getNextUp` | shows |
| `getPackageInfo` | plugins |
| `getPackages` | plugins |
| `getParentalRatings` | localization |
| `getPasswordResetProviders` | users |
| `getPersons` | items |
| `getPlaybackInfo` | playback |
| `getPlaylist` | playlists |
| `getPlaylistItems` | collections |
| `getPlaylists` | collections |
| `getPlaylistUser` | playlists |
| `getPlugins` | plugins |
| `getPostedPlaybackInfo` | playback |
| `getQueryFilters` | items |
| `getQueryFiltersLegacy` | items |
| `getQuickConnectEnabled` | users |
| `getRepositories` | plugins |
| `getResumeItems` | items |
| `getScheduledTask` | tasks |
| `getScheduledTasks` | tasks |
| `getSchedulesDirectCountries` | livestream |
| `getServerLogs` | logs |
| `getSongs` | music |
| `getStartupConfiguration` | startup |
| `getStartupUser` | startup |
| `getSyncPlayGroup` | sessions |
| `getSystemStorage` | system |
| `getTunerHostTypes` | livestream |
| `getUsers` | users |
| `getUtcTime` | system |
| `getViews` | items |
| `getVirtualFolders` | libraries |
| `installPackage` | plugins |
| `listBackups` | system |
| `logoutSession` | client |
| `movePlaylistItem` | playlists |
| `remoteSearch` | items |
| `removeFromCollection` | collections |
| `removeFromPlaylist` | playlists |
| `removeMediaPath` | libraries |
| `removeVirtualFolder` | libraries |
| `renameVirtualFolder` | libraries |
| `reportPlaybackProgress` | playback |
| `reportPlaybackStart` | playback |
| `reportPlaybackStopped` | playback |
| `restartServer` | system |
| `revokeKey` | keys |
| `scanLibrary` | libraries |
| `sendSessionMessage` | sessions |
| `setAccessToken` | client |
| `setChannelMapping` | livestream |
| `setFavorite` | items |
| `setPlayed` | items |
| `setRepositories` | plugins |
| `setStartupRemoteAccess` | startup |
| `shutdownServer` | system |
| `startRestoreBackup` | system |
| `startScheduledTask` | tasks |
| `stopScheduledTask` | tasks |
| `stopSession` | sessions |
| `subscribeSyncPlay` | sessions |
| `syncPlayBuffering` | sessions |
| `syncPlayMovePlaylistItem` | sessions |
| `syncPlayNextItem` | sessions |
| `syncPlayPause` | sessions |
| `syncPlayPing` | sessions |
| `syncPlayPreviousItem` | sessions |
| `syncPlayQueue` | sessions |
| `syncPlayReady` | sessions |
| `syncPlayRemoveFromPlaylist` | sessions |
| `syncPlaySeek` | sessions |
| `syncPlaySetIgnoreWait` | sessions |
| `syncPlaySetNewQueue` | sessions |
| `syncPlaySetPlaylistItem` | sessions |
| `syncPlaySetRepeatMode` | sessions |
| `syncPlaySetShuffleMode` | sessions |
| `syncPlayStop` | sessions |
| `syncPlayUnpause` | sessions |
| `uninstallPlugin` | plugins |
| `updateBrandingOptions` | branding |
| `updateConfiguration` | system |
| `updateDevice` | devices |
| `updateDisplayPreferences` | users |
| `updateItem` | items |
| `updateItemContentType` | items |
| `updateNamedConfiguration` | system |
| `updateNetworkConfiguration` | networking |
| `updatePlaylist` | playlists |
| `updateScheduledTaskTriggers` | tasks |
| `updateStartupConfiguration` | startup |
| `updateStartupUser` | startup |
| `updateUser` | users |
| `updateUserItemRating` | items |
| `updateUserPassword` | users |
| `updateUserPolicy` | users |
| `updateVirtualFolderOptions` | libraries |
| `uploadItemImage` | items |
| `uploadSplashscreen` | branding |
| `uploadUserImage` | users |

## Vérification

```sh
node scripts/api-report.mjs --check
node qa/api-contract/run.mjs --host thomo@10.50.20.12
```

