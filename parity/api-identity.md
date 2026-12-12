# Identité d’API — gate #226

Généré par `node scripts/api-identity.mjs` depuis `parity/api-reference.json` (249 endpoints de la référence `jellyfin/jellyfin-web@12.4.0`, commit `0a580ce`), `src/lib/api/domains/*`, `src/lib/api/client.ts` et `parity/api-extensions.json`. Ne pas éditer à la main.

## Règle

Une méthode de notre client peut ajouter une surface (helper, wrapper) seulement si **l’endpoint qu’elle appelle est déjà appelé par la référence**. Un endpoint absent de la référence est un écart de contrat : il est déclaré dans `parity/api-extensions.json` avec une raison, sinon le gate échoue. Un endpoint de la référence que nous n’appelons pas est un **manque** (dette visible, pas un échec).

## Chiffre

- **213 méthodes** portent 215 appels HTTP (sur 216 méthodes publiques) ;
- **208 conformes** : tous leurs endpoints existent dans la référence ;
- **5 écarts justifiés** (0 non justifiés) : endpoints absents de la référence, déclarés dans `parity/api-extensions.json` ;
- **49 manques** : endpoints de la référence que nous ne couvrons pas encore.
- 3 méthodes sans appel HTTP (WebSocket ou construction d’URL) : `getUserImageUrl`, `subscribeSessionCommands`, `subscribeSyncPlay`.

## Conformes

| Méthode | Endpoints |
| --- | --- |
| `addListingProvider` | `POST /livetv/listingproviders` |
| `addMediaPath` | `POST /library/virtualfolders/paths` |
| `addToCollection` | `POST /collections/{}/items` |
| `addToPlaylist` | `POST /playlists/{}/items` |
| `addTunerHost` | `POST /livetv/tunerhosts` |
| `addVirtualFolder` | `POST /library/virtualfolders` |
| `applySearchCriteria` | `POST /items/remotesearch/apply/{}` |
| `authenticate` | `POST /users/authenticatebyname` |
| `authorizeQuickConnect` | `POST /quickconnect/authorize` |
| `cancelLiveTvSeriesTimer` | `DELETE /livetv/seriestimers/{}` |
| `cancelLiveTvTimer` | `DELETE /livetv/timers/{}` |
| `completeStartup` | `POST /startup/complete` |
| `createBackup` | `POST /backup/create` |
| `createKey` | `POST /auth/keys` |
| `createLiveTvSeriesTimer` | `POST /livetv/seriestimers` |
| `createLiveTvTimer` | `POST /livetv/timers` |
| `createPlaylist` | `POST /playlists` |
| `createSyncPlayGroup` | `POST /syncplay/new` |
| `createUser` | `POST /users/new` |
| `deleteDevice` | `DELETE /devices` |
| `deleteItem` | `DELETE /items/{}` |
| `deleteItemImage` | `DELETE /items/{}/images/{}` |
| `deleteListingProvider` | `DELETE /livetv/listingproviders` |
| `deletePlaylist` | `DELETE /items/{}` |
| `deleteSplashscreen` | `DELETE /branding/splashscreen` |
| `deleteTunerHost` | `DELETE /livetv/tunerhosts` |
| `deleteUser` | `DELETE /users/{}` |
| `deleteUserImage` | `DELETE /users/{}/images/primary` |
| `disablePlugin` | `POST /plugins/{}/{}/disable` |
| `discoverTuners` | `GET /livetv/tuners/discover` |
| `downloadLogFile` | `GET /system/logs/log` |
| `downloadRemoteImage` | `POST /items/{}/remoteimages/download` |
| `enablePlugin` | `POST /plugins/{}/{}/enable` |
| `forgotPassword` | `POST /users/forgotpassword` |
| `forgotPasswordPin` | `POST /users/forgotpassword/pin` |
| `getAlbums` | `GET /items` |
| `getArtists` | `GET /persons` |
| `getAuthProviders` | `GET /auth/providers` |
| `getAvailableRemoteImages` | `GET /items/{}/remoteimages` |
| `getBitrateTestBytes` | `GET /playback/bitratetest` |
| `getBookFile` | `GET /items/{}/download` |
| `getBrandingOptions` | `GET /branding/configuration` |
| `getChannelMappingOptions` | `GET /livetv/channelmappingoptions` |
| `getChannels` | `GET /channels` |
| `getCollections` | `GET /items` |
| `getConfiguration` | `GET /system/configuration` |
| `getConfigurationPages` | `GET /web/configurationpages` |
| `getCountries` | `GET /localization/countries` |
| `getCultures` | `GET /localization/cultures` |
| `getCurrentUser` | `GET /users/me` |
| `getDefaultListingProvider` | `GET /livetv/listingproviders/default` |
| `getDevices` | `GET /devices` |
| `getDirectoryContents` | `GET /items` |
| `getDisplayPreferences` | `GET /displaypreferences/{}` |
| `getEndpointInfo` | `GET /system/endpoint` |
| `getEpisodes` | `GET /shows/{}/episodes` |
| `getGenre` | `GET /genres/{}` |
| `getGenres` | `GET /genres` |
| `getGroupingOptions` | `GET /users/{}/groupingoptions` |
| `getInstantMix` | `GET /items/{}/instantmix` |
| `getItem` | `GET /items/{}` |
| `getItemAncestors` | `GET /items/{}/ancestors` |
| `getItemCounts` | `GET /items/counts` |
| `getItemImageInfos` | `GET /items/{}/images` |
| `getItems` | `GET /items` |
| `getKeys` | `GET /auth/keys` |
| `getLatestMedia` | `GET /items/latest` |
| `getLibraryOptionsInfo` | `GET /libraries/availableoptions` |
| `getLineups` | `GET /livetv/listingproviders/lineups` |
| `getLiveTvChannel` | `GET /livetv/channels/{}` |
| `getLiveTvChannels` | `GET /livetv/channels` |
| `getLiveTvGuideInfo` | `GET /livetv/guideinfo` |
| `getLiveTvProgram` | `GET /livetv/programs/{}` |
| `getLiveTvPrograms` | `GET /livetv/programs` |
| `getLiveTvRecommendedPrograms` | `GET /livetv/programs/recommended` |
| `getLiveTvRecordings` | `GET /livetv/recordings` |
| `getLiveTvSeriesTimer` | `GET /livetv/seriestimers/{}` |
| `getLiveTvSeriesTimers` | `GET /livetv/seriestimers` |
| `getLiveTvTimer` | `GET /livetv/timers/{}` |
| `getLiveTvTimers` | `GET /livetv/timers` |
| `getLocalizationOptions` | `GET /localization/options` |
| `getLocalTrailers` | `GET /users/{}/items/{}/localtrailers` |
| `getLogEntries` | `GET /system/activitylog/entries` |
| `getLogFile` | `GET /system/logs/log` |
| `getLyrics` | `GET /audio/{}/lyrics` |
| `getMediaFolders` | `GET /library/mediafolders` |
| `getMetadataEditorInfo` | `GET /items/{}/metadataeditor` |
| `getMusicGenre` | `GET /musicgenres/{}` |
| `getNamedConfiguration` | `GET /system/configuration/{}` |
| `getNetworkConfiguration` | `GET /system/configuration/network` |
| `getNewLiveTvTimerDefaults` | `GET /livetv/timers/defaults` |
| `getNextUp` | `GET /shows/nextup` |
| `getPackageInfo` | `GET /packages/{}` |
| `getPackages` | `GET /packages` |
| `getParentalRatings` | `GET /localization/parentalratings` |
| `getPasswordResetProviders` | `GET /auth/passwordresetproviders` |
| `getPersons` | `GET /persons` |
| `getPlaybackInfo` | `POST /items/{}/playbackinfo` |
| `getPlaylist` | `GET /playlists/{}` |
| `getPlaylistItems` | `GET /playlists/{}/items` |
| `getPlaylists` | `GET /items` |
| `getPlaylistUser` | `GET /playlists/{}/users/{}` |
| `getPlugins` | `GET /plugins` |
| `getPostedPlaybackInfo` | `POST /items/{}/playbackinfo` |
| `getPublicSystemInfo` | `GET /system/info/public` |
| `getQueryFilters` | `GET /items/filters2` |
| `getQueryFiltersLegacy` | `GET /items/filters` |
| `getQuickConnectEnabled` | `GET /quickconnect/enabled` |
| `getRecordingFolders` | `GET /livetv/recordings/folders` |
| `getRemoteImageProviders` | `GET /items/{}/remoteimages/providers` |
| `getRepositories` | `GET /repositories` |
| `getResumeItems` | `GET /useritems/resume` |
| `getScheduledTask` | `GET /scheduledtasks/{}` |
| `getScheduledTasks` | `GET /scheduledtasks` |
| `getSchedulesDirectCountries` | `GET /livetv/listingproviders/schedulesdirect/countries` |
| `getSeasons` | `GET /shows/{}/seasons` |
| `getServerLogs` | `GET /system/logs` |
| `getSessions` | `GET /sessions` |
| `getSimilarItems` | `GET /items/{}/similar` |
| `getSongs` | `GET /items` |
| `getStartupConfiguration` | `GET /startup/configuration` |
| `getStartupUser` | `GET /startup/user` |
| `getStudios` | `GET /studios` |
| `getSyncPlayGroup` | `GET /syncplay/{}` |
| `getSyncPlayGroups` | `GET /syncplay/list` |
| `getSystemInfo` | `GET /system/info` |
| `getSystemStorage` | `GET /system/info/storage` |
| `getTunerHostTypes` | `GET /livetv/tunerhosts/types` |
| `getUser` | `GET /users/{}` |
| `getUsers` | `GET /users` |
| `getUtcTime` | `GET /getutctime` |
| `getViews` | `GET /userviews` |
| `getVirtualFolders` | `GET /library/virtualfolders` |
| `installPackage` | `POST /packages/installed/{}` |
| `joinSyncPlayGroup` | `POST /syncplay/join` |
| `leaveSyncPlayGroup` | `POST /syncplay/leave` |
| `listBackups` | `GET /backup` |
| `logoutSession` | `POST /sessions/logout` |
| `movePlaylistItem` | `POST /playlists/{}/items/{}/move/{}` |
| `refreshItem` | `POST /items/{}/refresh` |
| `remoteSearch` | `POST /items/remotesearch/{}` |
| `removeFromCollection` | `DELETE /collections/{}/items` |
| `removeFromPlaylist` | `DELETE /playlists/{}/items` |
| `removeMediaPath` | `DELETE /library/virtualfolders/paths` |
| `removeVirtualFolder` | `DELETE /library/virtualfolders` |
| `renameVirtualFolder` | `POST /library/virtualfolders/name` |
| `reportCapabilities` | `POST /sessions/capabilities/full` |
| `reportPlaybackProgress` | `POST /sessions/playing/progress` |
| `reportPlaybackStart` | `POST /sessions/playing` |
| `reportPlaybackStopped` | `POST /sessions/playing/stopped` |
| `restartServer` | `POST /system/restart` |
| `revokeKey` | `DELETE /auth/keys/{}` |
| `scanLibrary` | `POST /items/{}/refresh` |
| `sendCommand` | `POST /sessions/{}/command` |
| `sendPlayCommand` | `POST /sessions/{}/playing` |
| `sendPlayStateCommand` | `POST /sessions/{}/playing/{}` |
| `sendSessionMessage` | `POST /sessions/{}/message` |
| `setChannelMapping` | `POST /livetv/channelmappings` |
| `setFavorite` | `POST /userfavoriteitems/{}`, `DELETE /userfavoriteitems/{}` |
| `setPlayed` | `POST /userplayeditems/{}`, `DELETE /userplayeditems/{}` |
| `setRepositories` | `POST /repositories` |
| `setStartupRemoteAccess` | `POST /startup/remoteaccess` |
| `shutdownServer` | `POST /system/shutdown` |
| `startRestoreBackup` | `POST /backup/restore` |
| `startScheduledTask` | `POST /scheduledtasks/running/{}` |
| `stopActiveEncodings` | `DELETE /videos/activeencodings` |
| `stopScheduledTask` | `DELETE /scheduledtasks/running/{}` |
| `stopSession` | `POST /sessions/{}/playing/stop` |
| `syncPlayBuffering` | `POST /syncplay/buffering` |
| `syncPlayMovePlaylistItem` | `POST /syncplay/moveplaylistitem` |
| `syncPlayNextItem` | `POST /syncplay/nextitem` |
| `syncPlayPause` | `POST /syncplay/pause` |
| `syncPlayPing` | `POST /syncplay/ping` |
| `syncPlayPreviousItem` | `POST /syncplay/previousitem` |
| `syncPlayQueue` | `POST /syncplay/queue` |
| `syncPlayReady` | `POST /syncplay/ready` |
| `syncPlayRemoveFromPlaylist` | `POST /syncplay/removefromplaylist` |
| `syncPlaySeek` | `POST /syncplay/seek` |
| `syncPlaySetIgnoreWait` | `POST /syncplay/setignorewait` |
| `syncPlaySetNewQueue` | `POST /syncplay/setnewqueue` |
| `syncPlaySetPlaylistItem` | `POST /syncplay/setplaylistitem` |
| `syncPlaySetRepeatMode` | `POST /syncplay/setrepeatmode` |
| `syncPlaySetShuffleMode` | `POST /syncplay/setshufflemode` |
| `syncPlayUnpause` | `POST /syncplay/unpause` |
| `uninstallPlugin` | `DELETE /plugins/{}/{}` |
| `updateBrandingOptions` | `POST /system/configuration/{}` |
| `updateConfiguration` | `POST /system/configuration` |
| `updateDevice` | `POST /devices/options` |
| `updateDisplayPreferences` | `POST /displaypreferences/{}` |
| `updateItem` | `POST /items/{}` |
| `updateItemContentType` | `POST /items/{}/contenttype` |
| `updateItemImageIndex` | `POST /items/{}/images/{}/{}/index` |
| `updateLiveTvSeriesTimer` | `POST /livetv/seriestimers/{}` |
| `updateLiveTvTimer` | `POST /livetv/timers/{}` |
| `updateNamedConfiguration` | `POST /system/configuration/{}` |
| `updateNetworkConfiguration` | `POST /system/configuration/network` |
| `updatePlaylist` | `POST /playlists/{}` |
| `updateScheduledTaskTriggers` | `POST /scheduledtasks/{}/triggers` |
| `updateStartupConfiguration` | `POST /startup/configuration` |
| `updateStartupUser` | `POST /startup/user` |
| `updateUser` | `POST /users` |
| `updateUserConfiguration` | `POST /users/{}/configuration` |
| `updateUserPassword` | `POST /users/{}/password` |
| `updateUserPolicy` | `POST /users/{}/policy` |
| `updateVirtualFolderOptions` | `POST /library/virtualfolders/libraryoptions` |
| `uploadItemImage` | `POST /items/{}/images/{}` |
| `uploadSplashscreen` | `POST /branding/splashscreen` |
| `uploadUserImage` | `POST /users/{}/images/primary` |

## Écarts justifiés

| Méthode | Endpoint | Raison | Depuis |
| --- | --- | --- | --- |
| `getIntros` | `GET /items/{}/intros` | La référence demande les intros de l'utilisateur courant (GET /Users/{id}/Items/{id}/Intros) ; notre client n'expose pas encore l'identité courante et aucun écran n'utilise les intros. Le chemin moderne du SDK est servi par 12.4 (scénario de contrat getIntros). | 2026-12-06 |
| `getPerson` | `GET /persons/{}` | Équivalent déclaré de getArtist (ADR-0015) ; la release ne liste que GET /Persons et n'a plus d'écran artiste par nom. Le chemin est servi par 12.4 (sonde apiIdentityLegacyRoutes du harnais de contrat). | 2026-12-06 |
| `setUserItemRating` | `POST /useritems/{}/userdata` | Note numérique 0–10 que la release v12.4 n'utilise jamais (son apiclient ne connaît que updateUserItemRating(likes)) alors que le serveur 12.4 l'accepte : mesuré le 2026-12-07, valeurs 0–10 persistées, 11 et -1 rendent HTTP 400, null vaut 0, et Rating ≥ 6,5 force Likes=true. Notre note par étoiles (ADR-0016) en dépend ; scénario de contrat setUserItemRating. | 2026-12-07 |
| `syncPlayStop` | `POST /syncplay/stop` | Notre transport SyncPlay arrête la lecture du groupe ; la référence quitte le groupe (POST /SyncPlay/Leave) sans arrêter la lecture. L'endpoint est servi par 12.4 (sonde apiIdentityLegacyRoutes). | 2026-12-06 |
| `updateUserItemRating` | `POST /users/{}/items/{}/rating` | Membre apiClient de la référence, conservé pour l'identité de contrat et exercé par le harnais ; plus utilisé par l'UI depuis l'ADR-0016 (note par étoiles). Endpoint servi par 12.4 (sonde apiIdentityLegacyRoutes). | 2026-12-06 |

## Manques (dette visible)

| Endpoint de la référence | Membres de la référence | Note catalogue |
| --- | --- | --- |
| `* /collections` | — | — |
| `* /fallbackfont/fonts` | — | — |
| `* /fallbackfont/fonts/{}` | — | — |
| `* /items/{}/images/{}/{}` | `getScaledImageUrl` | getScaledImageUrl : helper local src/lib/ui/media-card/image.ts (vérifié par un GET réel) |
| `* /items/{}/remotesearch/subtitles/{}` | — | — |
| `* /movies/recommendations` | — | — |
| `* /quickconnect/connect` | — | — |
| `* /quickconnect/initiate` | — | — |
| `* /users/{}/images/{}/{}` | `getUserImageUrl` | getUserImageUrl : helper local src/lib/api/domains/users.ts (vérifié par un GET réel) |
| `DELETE /audio/{}/lyrics` | — | — |
| `DELETE /items/{}/images` | `deleteItemImage` | — |
| `DELETE /packages/installing/{}` | `cancelPackageInstallation` | cancelPackageInstallation : notre client n’expose pas l’annulation ; les paquets se lisent via GET /Packages et aucune installation n’est lancée par le gate (divergence de surface, ADR-0015) |
| `DELETE /users/{}/favoriteitems/{}` | `updateFavoriteStatus` | — |
| `DELETE /users/{}/images/{}/{}` | `deleteUserImage` | — |
| `DELETE /users/{}/playeditems/{}` | `markUnplayed` | — |
| `DELETE /videos/{}/alternatesources` | `deleteAlternateSources` | — |
| `GET /artists` | `getArtists` | getArtists : notre getArtists interroge GET /Persons, pas GET /Artists (ADR-0015) |
| `GET /artists/{}` | `getArtist` | getArtist : notre équivalent est getPerson → GET /Persons/{name} ; pas de surface /Artists/{name} (ADR-0015) |
| `GET /artists/albumartists` | `getAlbumArtists` | getAlbumArtists : notre modèle d’artistes passe par GET /Persons (getArtists) et les albums par GET /Items ; pas de surface /Artists/AlbumArtists (ADR-0015) |
| `GET /audio/{}/remotesearch/lyrics` | `searchRemoteLyrics` | — |
| `GET /environment/defaultdirectorybrowser` | — | — |
| `GET /environment/directorycontents` | `getDirectoryContents` | — |
| `GET /environment/drives` | `getDrives` | — |
| `GET /environment/parentpath` | `getParentPath` | — |
| `GET /items/{}/collections` | `getItemCollections` | — |
| `GET /items/{}/externalidinfos` | — | — |
| `GET /items/{}/thememedia` | `getThemeMedia` | — |
| `GET /mediasegments/{}` | `getItemSegments` | — |
| `GET /movies/recommendations` | `getMovieRecommendations` | — |
| `GET /shows/upcoming` | `getUpcomingEpisodes` | — |
| `GET /users/{}/items` | `getItems` | — |
| `GET /users/{}/items/{}` | `getItem` | — |
| `GET /users/{}/items/{}/intros` | `getIntros` | — |
| `GET /users/{}/items/{}/specialfeatures` | `getSpecialFeatures` | — |
| `GET /users/{}/items/latest` | `getLatestItems` | — |
| `GET /users/{}/items/root` | `getRootFolder` | getRootFolder : notre navigation part de GET /UserViews (bibliothèques), pas de la racine item /Users/{id}/Items/Root (ADR-0015) |
| `GET /videos/{}/additionalparts` | `getAdditionalVideoParts` | — |
| `POST /audio/{}/lyrics` | `uploadLyrics` | — |
| `POST /audio/{}/remotesearch/lyrics/{}` | `downloadRemoteLyrics` | — |
| `POST /environment/validatepath` | — | — |
| `POST /library/virtualfolders/paths/update` | `updateMediaPath` | — |
| `POST /livestreams/mediainfo` | `getLiveStreamMediaInfo` | — |
| `POST /livestreams/open` | — | — |
| `POST /livetv/programs` | `getLiveTvPrograms` | — |
| `POST /users/{}/favoriteitems/{}` | `updateFavoriteStatus` | — |
| `POST /users/{}/playeditems/{}` | `markPlayed` | — |
| `POST /users/authenticatewithquickconnect` | `quickConnect` | quickConnect : nous n’initions pas de connexion QuickConnect ; nous exposons l’approbation (POST /QuickConnect/Authorize) et l’activation (GET /QuickConnect/Enabled) |
| `POST /videos/{}/subtitles` | `uploadSubtitle` | — |
| `POST /videos/mergeversions` | — | — |

## Vérification

```sh
node scripts/api-reference.mjs --check
node scripts/api-identity.mjs --check
```

