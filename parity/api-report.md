# Contrat API — gate M8

Généré par `node scripts/api-report.mjs` depuis `parity/api.json` (116 entrées) et `parity/api-catalog.json`. Ne pas éditer à la main.

## Chiffre réel

- **91/116 exercées contre le serveur jetable** (méthode, chemin, query, corps et DTO assertés) ;
- 25/116 locales : pas d'appel HTTP par conception, assertion sur notre équivalent réel ;
- aucune non-exerçable : chaque méthode absente d'une requête réelle a un équivalent local asserté.

Ce n'est donc pas un « 116/116 » : 91 méthodes sont prouvées par une requête réelle, 25 par une assertion locale et aucune ne reste justifiée.

## Méthodes

| # | Membre | Type | Statut | Endpoint / raison | Test |
| ---: | --- | --- | --- | --- | --- |
| 1 | `_sdk` | property | **locale** | le SDK reste interne à client.ts ; les écrans passent par les domaines typés (règle ESLint) | `contract.ts#_sdk` |
| 2 | `accessToken` | method | **exercée** | `GET /Users/Me` | `contract.ts#accessToken` |
| 3 | `ajax` | method | **locale** | remplacé par run() typé ; aucune échappatoire HTTP brute dans la façade | `contract.ts#ajax` |
| 4 | `appName` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#appName` |
| 5 | `appVersion` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#appVersion` |
| 6 | `authenticateUserByName` | method | **exercée** | `POST /Users/AuthenticateByName` | `contract.ts#authenticateUserByName` |
| 7 | `cancelLiveTvSeriesTimer` | method | **exercée** | `DELETE /LiveTv/SeriesTimers/{id}` | `contract.ts#cancelLiveTvSeriesTimer` |
| 8 | `cancelLiveTvTimer` | method | **exercée** | `DELETE /LiveTv/Timers/{id}` | `contract.ts#cancelLiveTvTimer` |
| 9 | `cancelPackageInstallation` | method | **locale** | notre client n’expose pas l’annulation ; les paquets se lisent via GET /Packages et aucune installation n’est lancée par le gate (divergence de surface, ADR-0015) | `contract.ts#cancelPackageInstallation` |
| 10 | `createLiveTvSeriesTimer` | method | **exercée** | `POST /LiveTv/SeriesTimers` | `contract.ts#createLiveTvSeriesTimer` |
| 11 | `createLiveTvTimer` | method | **exercée** | `POST /LiveTv/Timers` | `contract.ts#createLiveTvTimer` |
| 12 | `createSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/New` | `contract.ts#createSyncPlayGroup` |
| 13 | `deleteItem` | method | **exercée** | `DELETE /Items/{id}` | `contract.ts#deleteItem` |
| 14 | `deleteItemImage` | method | **exercée** | `DELETE /Items/{id}/Images/{type}[/{index}]` | `contract.ts#deleteItemImage` |
| 15 | `deviceId` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#deviceId` |
| 16 | `deviceName` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#deviceName` |
| 17 | `downloadRemoteImage` | method | **exercée** | `POST /Items/{id}/RemoteImages/Download` | `contract.ts#downloadRemoteImage` |
| 18 | `enableAutomaticBitrateDetection` | property | **locale** | réglage local (src/lib/playback/quality.ts), pas un appel HTTP | `contract.ts#enableAutomaticBitrateDetection` |
| 19 | `enableAutomaticNetworking` | property | **locale** | la couche connexion ne sonde pas le réseau ; choix manuel (divergence assumée) | `contract.ts#enableAutomaticNetworking` |
| 20 | `getAlbumArtists` | method | **locale** | notre modèle d’artistes passe par GET /Persons (getArtists) et les albums par GET /Items ; pas de surface /Artists/AlbumArtists (ADR-0015) | `contract.ts#getAlbumArtists` |
| 21 | `getArtist` | method | **locale** | notre équivalent est getPerson → GET /Persons/{name} ; pas de surface /Artists/{name} (ADR-0015) | `contract.ts#getArtist` |
| 22 | `getArtists` | method | **locale** | notre getArtists interroge GET /Persons, pas GET /Artists (ADR-0015) | `contract.ts#getArtists` |
| 23 | `getAvailableRemoteImages` | method | **exercée** | `GET /Items/{id}/RemoteImages` | `contract.ts#getAvailableRemoteImages` |
| 24 | `getCountries` | method | **exercée** | `GET /Localization/Countries` | `contract.ts#getCountries` |
| 25 | `getCultures` | method | **exercée** | `GET /Localization/Cultures` | `contract.ts#getCultures` |
| 26 | `getCurrentUser` | method | **exercée** | `GET /Users/Me` | `contract.ts#getCurrentUser` |
| 27 | `getCurrentUserId` | method | **exercée** | `GET /Users/Me` | `contract.ts#getCurrentUserId` |
| 28 | `getDirectoryContents` | method | **exercée** | `GET /Items?parentId=&recursive=false` | `contract.ts#getDirectoryContents` |
| 29 | `getEndpointInfo` | method | **exercée** | `GET /System/Endpoint` | `contract.ts#getEndpointInfo` |
| 30 | `getEpisodes` | method | **exercée** | `GET /Shows/{id}/Episodes` | `contract.ts#getEpisodes` |
| 31 | `getFilters` | method | **exercée** | `GET /Items/Filters` | `contract.ts#getFilters` |
| 32 | `getGenre` | method | **exercée** | `GET /Genres/{name}` | `contract.ts#getGenre` |
| 33 | `getInstantMixFromItem` | method | **exercée** | `GET /Items/{id}/InstantMix` | `contract.ts#getInstantMixFromItem` |
| 34 | `getIntros` | method | **exercée** | `GET /Items/{id}/Intros` | `contract.ts#getIntros` |
| 35 | `getItem` | method | **exercée** | `GET /Items/{id}` | `contract.ts#getItem` |
| 36 | `getItemImageInfos` | method | **exercée** | `GET /Items/{id}/Images` | `contract.ts#getItemImageInfos` |
| 37 | `getItems` | method | **exercée** | `GET /Items` | `contract.ts#getItems` |
| 38 | `getJSON` | method | **locale** | remplacé par les méthodes typées ; run() est le seul point HTTP | `contract.ts#getJSON` |
| 39 | `getLiveTvChannel` | method | **exercée** | `GET /LiveTv/Channels/{id}` | `contract.ts#getLiveTvChannel` |
| 40 | `getLiveTvChannels` | method | **exercée** | `GET /LiveTv/Channels` | `contract.ts#getLiveTvChannels` |
| 41 | `getLiveTvGuideInfo` | method | **exercée** | `GET /LiveTv/GuideInfo` | `contract.ts#getLiveTvGuideInfo` |
| 42 | `getLiveTvProgram` | method | **exercée** | `GET /LiveTv/Programs/{id}` | `contract.ts#getLiveTvProgram` |
| 43 | `getLiveTvPrograms` | method | **exercée** | `GET /LiveTv/Programs` | `contract.ts#getLiveTvPrograms` |
| 44 | `getLiveTvRecommendedPrograms` | method | **exercée** | `GET /LiveTv/Programs/Recommended` | `contract.ts#getLiveTvRecommendedPrograms` |
| 45 | `getLiveTvRecordings` | method | **exercée** | `GET /LiveTv/Recordings` | `contract.ts#getLiveTvRecordings` |
| 46 | `getLiveTvSeriesTimer` | method | **exercée** | `GET /LiveTv/SeriesTimers/{id}` | `contract.ts#getLiveTvSeriesTimer` |
| 47 | `getLiveTvTimer` | method | **exercée** | `GET /LiveTv/Timers/{id}` | `contract.ts#getLiveTvTimer` |
| 48 | `getLiveTvTimers` | method | **exercée** | `GET /LiveTv/Timers` | `contract.ts#getLiveTvTimers` |
| 49 | `getLocalTrailers` | method | **exercée** | `GET /Users/{id}/Items/{id}/LocalTrailers` | `contract.ts#getLocalTrailers` |
| 50 | `getMaxBandwidth` | property | **locale** | calcul local depuis la Network Information API (src/lib/playback/bitrate.ts) | `contract.ts#getMaxBandwidth` |
| 51 | `getMusicGenre` | method | **exercée** | `GET /MusicGenres/{genreName}` | `contract.ts#getMusicGenre` |
| 52 | `getNamedConfiguration` | method | **exercée** | `GET /System/Configuration/{key}` | `contract.ts#getNamedConfiguration` |
| 53 | `getNewLiveTvTimerDefaults` | method | **exercée** | `GET /LiveTv/Timers/Defaults` | `contract.ts#getNewLiveTvTimerDefaults` |
| 54 | `getNextUpEpisodes` | method | **exercée** | `GET /Shows/NextUp` | `contract.ts#getNextUpEpisodes` |
| 55 | `getPeople` | method | **exercée** | `GET /Persons` | `contract.ts#getPeople` |
| 56 | `getPublicSystemInfo` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#getPublicSystemInfo` |
| 57 | `getPublicUsers` | method | **locale** | notre écran de connexion ne liste pas les utilisateurs publics ; l’équivalent est authenticate() (POST /Users/AuthenticateByName) puis GET /Users pour l’annuaire admin | `contract.ts#getPublicUsers` |
| 58 | `getQuickConnect` | method | **exercée** | `GET /QuickConnect/Enabled` | `contract.ts#getQuickConnect` |
| 59 | `getRemoteImageProviders` | method | **exercée** | `GET /Items/{id}/RemoteImages/Providers` | `contract.ts#getRemoteImageProviders` |
| 60 | `getRootFolder` | method | **locale** | notre navigation part de GET /UserViews (bibliothèques), pas de la racine item /Users/{id}/Items/Root (ADR-0015) | `contract.ts#getRootFolder` |
| 61 | `getSavedEndpointInfo` | method | **locale** | notre couche conserve l’URL de base, pas un EndPointInfo cacheté (divergence assumée) | `contract.ts#getSavedEndpointInfo` |
| 62 | `getScaledImageUrl` | method | **locale** | helper local src/lib/ui/media-card/image.ts (vérifié par un GET réel) | `contract.ts#getScaledImageUrl` |
| 63 | `getSeasons` | method | **exercée** | `GET /Shows/{id}/Seasons` | `contract.ts#getSeasons` |
| 64 | `getServerTime` | method | **exercée** | `GET /GetUtcTime` | `contract.ts#getServerTime` |
| 65 | `getSessions` | method | **exercée** | `GET /Sessions` | `contract.ts#getSessions` |
| 66 | `getSimilarItems` | method | **exercée** | `GET /Items/{id}/Similar` | `contract.ts#getSimilarItems` |
| 67 | `getSyncPlayGroups` | method | **exercée** | `GET /SyncPlay/List` | `contract.ts#getSyncPlayGroups` |
| 68 | `getSystemInfo` | method | **exercée** | `GET /System/Info` | `contract.ts#getSystemInfo` |
| 69 | `getUrl` | method | **locale** | remplacé par baseUrl + helpers typés | `contract.ts#getUrl` |
| 70 | `getUser` | method | **exercée** | `GET /Users/{id}` | `contract.ts#getUser` |
| 71 | `getUserImageUrl` | method | **locale** | helper local src/lib/api/domains/users.ts (vérifié par un GET réel) | `contract.ts#getUserImageUrl` |
| 72 | `handleMessageReceived` | method | **locale** | traité par subscribeSyncPlay (SDK) ; pas de handler public séparé | `contract.ts#handleMessageReceived` |
| 73 | `joinSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/Join` | `contract.ts#joinSyncPlayGroup` |
| 74 | `leaveSyncPlayGroup` | method | **exercée** | `POST /SyncPlay/Leave` | `contract.ts#leaveSyncPlayGroup` |
| 75 | `logout` | method | **exercée** | `POST /Sessions/Logout` | `contract.ts#logout` |
| 76 | `manualAddressOnly` | property | **locale** | réglage local de la couche connexion (src/lib/connection/web-config.ts) | `contract.ts#manualAddressOnly` |
| 77 | `markPlayed` | method | **exercée** | `POST /UserPlayedItems/{id}` | `contract.ts#markPlayed` |
| 78 | `markUnplayed` | method | **exercée** | `DELETE /UserPlayedItems/{id}` | `contract.ts#markUnplayed` |
| 79 | `normalizeImageOptions` | property | **locale** | helper local imageUrlFor (fillWidth/fillHeight/quality/tag/api_key) | `contract.ts#normalizeImageOptions` |
| 80 | `onAuthenticated` | property | **locale** | remplacé par le résultat d’authenticate() consommé par les stores | `contract.ts#onAuthenticated` |
| 81 | `quickConnect` | method | **locale** | nous n’initions pas de connexion QuickConnect ; nous exposons l’approbation (POST /QuickConnect/Authorize) et l’activation (GET /QuickConnect/Enabled) | `contract.ts#quickConnect` |
| 82 | `refreshItem` | method | **exercée** | `POST /Items/{id}/Refresh` | `contract.ts#refreshItem` |
| 83 | `reportCapabilities` | method | **exercée** | `POST /Sessions/Capabilities/Full` | `contract.ts#reportCapabilities` |
| 84 | `requestSyncPlayBuffering` | method | **exercée** | `POST /SyncPlay/Buffering` | `contract.ts#requestSyncPlayBuffering` |
| 85 | `requestSyncPlayMovePlaylistItem` | method | **exercée** | `POST /SyncPlay/MovePlaylistItem` | `contract.ts#requestSyncPlayMovePlaylistItem` |
| 86 | `requestSyncPlayNextItem` | method | **exercée** | `POST /SyncPlay/NextItem` | `contract.ts#requestSyncPlayNextItem` |
| 87 | `requestSyncPlayPause` | method | **exercée** | `POST /SyncPlay/Pause` | `contract.ts#requestSyncPlayPause` |
| 88 | `requestSyncPlayPreviousItem` | method | **exercée** | `POST /SyncPlay/PreviousItem` | `contract.ts#requestSyncPlayPreviousItem` |
| 89 | `requestSyncPlayQueue` | method | **exercée** | `POST /SyncPlay/Queue` | `contract.ts#requestSyncPlayQueue` |
| 90 | `requestSyncPlayReady` | method | **exercée** | `POST /SyncPlay/Ready` | `contract.ts#requestSyncPlayReady` |
| 91 | `requestSyncPlayRemoveFromPlaylist` | method | **exercée** | `POST /SyncPlay/RemoveFromPlaylist` | `contract.ts#requestSyncPlayRemoveFromPlaylist` |
| 92 | `requestSyncPlaySeek` | method | **exercée** | `POST /SyncPlay/Seek` | `contract.ts#requestSyncPlaySeek` |
| 93 | `requestSyncPlaySetIgnoreWait` | method | **exercée** | `POST /SyncPlay/SetIgnoreWait` | `contract.ts#requestSyncPlaySetIgnoreWait` |
| 94 | `requestSyncPlaySetNewQueue` | method | **exercée** | `POST /SyncPlay/SetNewQueue` | `contract.ts#requestSyncPlaySetNewQueue` |
| 95 | `requestSyncPlaySetPlaylistItem` | method | **exercée** | `POST /SyncPlay/SetPlaylistItem` | `contract.ts#requestSyncPlaySetPlaylistItem` |
| 96 | `requestSyncPlaySetRepeatMode` | method | **exercée** | `POST /SyncPlay/SetRepeatMode` | `contract.ts#requestSyncPlaySetRepeatMode` |
| 97 | `requestSyncPlaySetShuffleMode` | method | **exercée** | `POST /SyncPlay/SetShuffleMode` | `contract.ts#requestSyncPlaySetShuffleMode` |
| 98 | `requestSyncPlayUnpause` | method | **exercée** | `POST /SyncPlay/Unpause` | `contract.ts#requestSyncPlayUnpause` |
| 99 | `restartServer` | method | **locale** | notre client expose restartServer (POST /System/Restart) mais le gate ne peut pas redémarrer le serveur qu’il teste ; assertion de surface seulement | `contract.ts#restartServer` |
| 100 | `sendCommand` | method | **exercée** | `POST /Sessions/{id}/Command` | `contract.ts#sendCommand` |
| 101 | `sendPlayCommand` | method | **exercée** | `POST /Sessions/{id}/Playing` | `contract.ts#sendPlayCommand` |
| 102 | `sendPlayStateCommand` | method | **exercée** | `POST /Sessions/{id}/Playing/{command}` | `contract.ts#sendPlayStateCommand` |
| 103 | `serverAddress` | method | **locale** | exposée par client.baseUrl (pas d’accesseur séparé) | `contract.ts#serverAddress` |
| 104 | `serverId` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#serverId` |
| 105 | `serverInfo` | method | **exercée** | `GET /System/Info` | `contract.ts#serverInfo` |
| 106 | `serverVersion` | method | **exercée** | `GET /System/Info/Public` | `contract.ts#serverVersion` |
| 107 | `setAuthenticationInfo` | method | **locale** | client.setAccessToken(), vérifié par un appel authentifié réel | `contract.ts#setAuthenticationInfo` |
| 108 | `stopActiveEncodings` | method | **exercée** | `DELETE /Videos/ActiveEncodings` | `contract.ts#stopActiveEncodings` |
| 109 | `subscribe` | method | **locale** | subscribeSyncPlay ouvre le WebSocket /socket réel et se désabonne | `contract.ts#subscribe` |
| 110 | `updateFavoriteStatus` | method | **exercée** | `POST|DELETE /UserFavoriteItems/{id}` | `contract.ts#updateFavoriteStatus` |
| 111 | `updateItem` | method | **exercée** | `POST /Items/{id}` | `contract.ts#updateItem` |
| 112 | `updateItemImageIndex` | method | **exercée** | `POST /Items/{id}/Images/{type}/{index}/Index` | `contract.ts#updateItemImageIndex` |
| 113 | `updateLiveTvSeriesTimer` | method | **exercée** | `POST /LiveTv/SeriesTimers/{id}` | `contract.ts#updateLiveTvSeriesTimer` |
| 114 | `updateLiveTvTimer` | method | **exercée** | `POST /LiveTv/Timers/{id}` | `contract.ts#updateLiveTvTimer` |
| 115 | `updateUserConfiguration` | method | **exercée** | `POST /Users/{id}/Configuration` | `contract.ts#updateUserConfiguration` |
| 116 | `updateUserPolicy` | method | **exercée** | `POST /Users/{id}/Policy` | `contract.ts#updateUserPolicy` |

## Non-exerçables (justifiées)

Aucune.

## Extensions additives (hors parité)

161 méthodes de notre client n'ont pas d'équivalent dans les 116 de la référence. Elles sont assumées (M4/M6/M7) et ne comptent pas dans le gate.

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
| `authenticateWithQuickConnect` | quickconnect |
| `authorizeQuickConnect` | quickconnect |
| `completeStartup` | startup |
| `connectQuickConnect` | quickconnect |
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
| `forgotPassword` | users |
| `forgotPasswordPin` | users |
| `getAlbums` | music |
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
| `getGenres` | music |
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
| `getPerson` | items |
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
| `getRecordingFolders` | livestream |
| `getRepositories` | plugins |
| `getResumeItems` | items |
| `getScheduledTask` | tasks |
| `getScheduledTasks` | tasks |
| `getSchedulesDirectCountries` | livestream |
| `getServerLogs` | logs |
| `getSongs` | music |
| `getStartupConfiguration` | startup |
| `getStartupUser` | startup |
| `getStudios` | items |
| `getSyncPlayGroup` | sessions |
| `getSystemStorage` | system |
| `getTunerHostTypes` | livestream |
| `getUsers` | users |
| `getUtcTime` | system |
| `getViews` | items |
| `getVirtualFolders` | libraries |
| `initiateQuickConnect` | quickconnect |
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
| `revokeKey` | keys |
| `scanLibrary` | libraries |
| `sendSessionMessage` | sessions |
| `setAccessToken` | client |
| `setChannelMapping` | livestream |
| `setFavorite` | items |
| `setPlayed` | items |
| `setRepositories` | plugins |
| `setStartupRemoteAccess` | startup |
| `setUserItemRating` | items |
| `shutdownServer` | system |
| `startRestoreBackup` | system |
| `startScheduledTask` | tasks |
| `stopScheduledTask` | tasks |
| `stopSession` | sessions |
| `subscribeSessionCommands` | sessions |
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
| `updateVirtualFolderOptions` | libraries |
| `uploadItemImage` | items |
| `uploadSplashscreen` | branding |
| `uploadUserImage` | users |

## Vérification

```sh
node scripts/api-report.mjs --check
node qa/api-contract/run.mjs --host thomo@10.50.20.12
```

