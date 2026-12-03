# ADR-0010 — Changement de piste audio/sous-titre et transcode audio seul

- **Statut** : accepté
- **Date** : 2026-12-03
- **Portée** : issue 35 (pistes audio, sous-titres, transcode audio). La sélection
  visuelle complète arrive avec l'OSD #37.

## Contexte

`jellyfin-web@6d967b1` (`src/components/playback/playbackmanager.js`) change de piste
de deux façons :

- `setAudioStreamIndex` : si la lecture est déjà un transcode, ou si le navigateur ne
  sait pas choisir une piste (`canSetAudioStreamIndex`, faux sur Chrome), il appelle
  `changeStream(player, currentTicks, { AudioStreamIndex })`. Sinon il teste
  `isAudioStreamSupported` (conteneur + codec audio dans les `DirectPlayProfiles`) et
  ne re-négocie que si la piste n'est pas couverte ;
- `setSubtitleStreamIndex` : une piste `External`, ou `Embed` hors transcode, est
  sélectionnée côté client (`player.setSubtitleStreamIndex`). `Encode`, HLS ou `Embed`
  dans un flux transcodé rejouent `PlaybackInfo` avec `SubtitleStreamIndex`.

`changeStream` rejoue `POST /Items/{id}/PlaybackInfo` avec `StartTimeTicks` égal à la
position courante, le même `MediaSourceId` et les index demandés. Le lecteur reprend
ensuite le flux au bon offset.

## Décision

### 1. Service pur `src/lib/playback/tracks.ts`

- `listAudioTracks` / `listSubtitleTracks` exposent les `MediaStream` utiles (index,
  langue, codec, DEFAULT/FORCED, mode de livraison) sans UI ;
- `defaultAudioTrackIndex` applique `AudioLanguagePreference` sauf si
  `PlayDefaultAudioTrack` demande le défaut du fichier ; `defaultSubtitleTrackIndex`
  réutilise `selectSubtitleIndex` (#34) ;
- `selectAudioTrack` rejoue toujours `PlaybackInfo` (comportement Chrome de la
  référence) en envoyant `AllowVideoStreamCopy: true` et
  `AllowAudioStreamCopy: isAudioStreamSupported(...)`. Quand la piste n'est pas
  supportée, le serveur répond un `TranscodingUrl` avec `VideoCodec=copy` :
  `isVideoCopied(decision)` le vérifie sans deviner localement ;
- `selectSubtitleTrack` rend `restart: false` pour une piste rendue côté client et
  `restart: true` (nouveau `PlaybackInfo`) sinon ;
- `nextAudioIndex` / `nextSubtitleIndex` reproduisent le cycle de
  `changeAudioStream` / `changeSubtitleStream` (sous-titres : désactivation `-1`
  comprise).

### 2. Intégration `VideoPage`

La page possède un `PlaybackReporter` unique par item. Les lecteurs s'y rattachent
(`attachPlaybackReporting(..., { stopOnDetach: false })`) : un changement de piste qui
démonte/remonte le lecteur ne produit ni `Stopped` ni second `Playing`, et la
progression #36 continue. La position courante (`reporter.positionTicks`) est passée
dans `StartTimeTicks` puis au lecteur via `startPositionTicks`.

L'API `selectAudio(index)` / `selectSubtitle(index)` est exportée du composant ;
l'OSD #37 s'y branchera. Pour les tests, `?tracks=1` affiche deux boutons minimaux
(audio suivant, sous-titre suivant) **uniquement en DEV** (`import.meta.env.DEV`,
comme `#/_states`) : rien n'est livré en production avant #37, et les e2e de pistes
tournent sur le serveur de dev.

### 3. Préférences

Les clés de la référence sont conservées telles quelles : `AudioLanguagePreference`,
`SubtitleLanguagePreference`, `SubtitleMode` (`target: userConfig`, donc persistées par
utilisateur via la configuration serveur). Aucune nouvelle clé localStorage n'est
introduite.

## Conséquences

- Le changement audio peut transiter par un transcode dont seule l'audio est réencodée,
  à condition que le `DeviceProfile` déclare la vidéo en direct play (c'est déjà le
  cas depuis #31).
- Sur Chrome, un changement vers une piste audio supportée re-négocie quand même le
  flux : c'est le comportement de la référence, qui ne peut pas changer `audioTracks`
  côté navigateur. Le serveur peut alors répondre en direct play.
- Un sous-titre `Encode` ou un `Embed` dans un flux HLS exige un redémarrage du flux ;
  le coût est assumé, comme dans la référence.
