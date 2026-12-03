# 0011 — Cast Chromecast : protocole du sender et contrôle de session

- Statut : accepté
- Date : 2026-12-03
- Issue : #40

## Contexte

`jellyfin-web@6d967b1` envoie la lecture à un receiver Google Cast depuis
`src/plugins/chromecastPlayer/plugin.js`. Le SDK sender n'est pas une dépendance npm :
`castSenderApi.ts` injecte `https://www.gstatic.com/cv/js/sender/v1/cast_sender.js` dans
la page. Aucun appareil Chromecast n'est disponible dans l'environnement de test.

## Décision

### Aucune URL de flux n'est transmise au receiver

La référence ne construit pas d'URL de média pour le Cast. Elle envoie un message
`PlayNow` dans le namespace `urn:x-cast:com.connectsdk` avec :

- des stubs d'items (`Id`, `ServerId`, `Name`, `Type`, `MediaType`, `IsFolder`) ;
- les options de lecture (`startPositionTicks`, `mediaSourceId`, `audioStreamIndex`,
  `subtitleStreamIndex`, `startIndex`) ;
- le contexte serveur (`serverAddress`, `serverId`, `serverVersion`, `userId`,
  `deviceId`, `accessToken`, `receiverName`, `maxBitrate`).

Le receiver Jellyfin négocie lui-même l'URL du flux via `PlaybackInfo`. La « stratégie
d'URL » reprise est donc celle de `serverAddress` (`plugin.js:335-344`) : une adresse
`localhost`/loopback est remplacée par `LocalAddress`, car le receiver ne peut pas
joindre le loopback du navigateur. Les tests vérifient ce message octet pour octet.

### Receiver ID

`CastReceiverId` vient de `User.Configuration` (default serveur : `F007D354`, « Stable » ;
l'instable est `6F511C87`). Il est repris tel quel ; si la configuration est absente, le
client retombe sur `F007D354`.

### Chargement paresseux et CSP

Le SDK n'est jamais importé par le bundle ni précaché par `sw.js`. Il n'est injecté
qu'à l'ouverture du menu Cast (`CastController.open()`). Un script bloqué (CSP, réseau),
hors ligne, ou un navigateur sans Cast produit une erreur typée (`sdk-blocked`,
`sdk-offline`, `sdk-unavailable`) et la lecture locale continue. Aucune exception n'est
propagée à l'UI.

### Découverte et choix de l'appareil

Le SDK sender n'expose pas de liste d'appareils : `chrome.cast.requestSession()` ouvre
le sélecteur natif de Google. L'UI reste honnête : elle affiche un receiver disponible
(`Google Cast`) lorsque `receiverListener` répond `available`, puis le sélecteur natif
choisit l'appareil. Aucune liste d'appareils n'est inventée.

### Une seule sortie média

`PlaybackSession` gagne le type `cast`. Quand le receiver joue, la page réclame `cast` :
la vidéo locale est démontée, son reporter reçoit `Stopped`, et aucun contrôle local ne
reste actif. À l'arrêt ou à la perte de session, la page reprend en local à la position
du receiver (`Seek`/`playbackprogress`/statuts média) avec un nouveau reporter.

## Conséquences

- Les tests unitaires et E2E utilisent un SDK mocké exposant l'API publique du sender :
  découverte, connexion, `PlayNow`, commandes, progression, déconnexion et erreurs.
- **Aucun test matériel** : un receiver physique n'est pas disponible en CI. Le
  protocole et l'UI sont couverts, pas l'interopérabilité réelle avec un Chromecast.
- Le sélecteur d'appareil est celui de Google ; tester un choix multi-appareils
  nécessiterait le SDK receiver ou un appareil réel.
- Une CSP de déploiement doit autoriser `script-src https://www.gstatic.com` et les
  connexions du receiver vers `serverAddress`. Sans cela l'UI affiche l'erreur de repli.
