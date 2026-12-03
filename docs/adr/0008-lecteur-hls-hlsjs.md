# ADR-0008 — Lecteur HLS : `hls.js` chargé à la demande

- **Statut** : accepté
- **Date** : 2026-12-03
- **Portée** : issue 32 (lecture HLS des flux transcodés). Complète l'ADR-0007
  (`pdfjs-dist` à la demande) ; aucune autre dépendance n'est ajoutée.

## Contexte

Une décision de négociation (`#31`) peut imposer un transcode HLS
(`TranscodingSubProtocol: hls`, `TranscodingUrl` en `.m3u8`). Tous les navigateurs ne
lisent pas HLS nativement : Chrome, Firefox et Edge (hors iOS) ne l'implémentent pas ou
pas de façon fiable. La référence `jellyfin-web@6d967b1`
(`src/plugins/htmlVideoPlayer/plugin.js:552-585`) charge **hls.js 1.7.4** en `import()`
dynamique et lui passe une configuration précise (buffer, timeout de manifeste, reprise,
HDR). Le choix hls.js / natif est fait par `enableHlsJsPlayerForCodecs`
(`src/components/htmlMediaHelper.js:33-78`) : hls.js partout où `MediaSource` existe,
sauf iOS/Tizen/webOS et Safari en VOD (HLS natif).

Le cahier des charges impose la même configuration que la référence, un repli natif
Safari, des reprises d'erreur **bornées**, et aucun alourdissement du bundle initial.

## Décision

Adopter **`hls.js` 1.7.4**, épinglé, et ne l'importer que depuis le lecteur :

- `src/lib/playback/hls.ts` construit la config **sans importer hls.js au runtime** :
  les valeurs sont des constantes (`REFERENCE_HLS`) comparées à une fixture extraite de
  la référence par `scripts/gen-reference-hls-config.mjs`
  (`tests/fixtures/playback/hls-reference.json`). Chaque valeur porte son fichier et sa
  ligne.
- `HlsPlayer.svelte` est le **seul** module qui contient `import('hls.js')`. Le loader est
  injectable (`loadHls`) pour les tests unitaires ; en production, Vite en fait un chunk
  séparé, fetché à la première décision `transcode`.
- `VideoPage` route `decision.mode === 'transcode'` vers `HlsPlayer` ; `direct`/`remux`
  restent sur `DirectPlayer`. Aucun changement du registre d'écrans.

### Configuration (valeurs de la référence)

| Réglage | Valeur | Source |
|---|---|---|
| `lowLatencyMode` | `false` | `plugin.js:123` |
| `backBufferLength` | `Infinity` | `plugin.js:124` |
| `liveBackBufferLength` | `90` | `plugin.js:127` |
| `maxBufferLength` | `30` s | `plugin.js:557` |
| `maxBufferLength` haut débit | `6` s | `plugin.js:564` |
| Seuil haut débit | `25 000 000` bit/s | `plugin.js:563` |
| `manifestLoadingTimeOut` | `20 000` ms | `plugin.js:569` |
| `videoPreference.preferHDR` | `true` | `plugin.js:572` |
| `startPosition` | ticks / 10 000 000 | `plugin.js:568` |
| Reprise `#t=` | secondes | `plugin.js:598-601` |
| Fenêtre de reprise média | `3 000` ms | `htmlMediaHelper.js:94` |

Le buffer de 6 s ne s'applique que sur Chrome/Edge Chromium/Firefox au-dessus de
25 Mbit/s, comme dans la référence (gros fragments 4K des encodeurs matériels).

### Choix du moteur

`shouldUseHlsJs` reproduit `enableHlsJsPlayerForCodecs` : pas de `MediaSource` → natif ;
iOS/Tizen/webOS → natif ; Safari VOD → natif ; Safari + VP9 → hls.js ; Chromium et
Android → hls.js même si le HLS natif existe. La reprise `startPositionTicks` est passée
dans la config et dans le fragment `#t=` (référence `plugin.js:601`).

### Reprises bornées (divergence assumée)

La référence relance `hls.startLoad()` sans plafond sur une erreur réseau et garde ses
dates de reprise dans des variables de module partagées. La référence peut donc boucler.
Ici `HlsRecoveryController` est **par instance** et plafonne :

- réponse HTTP ≥ 400 → échec immédiat (pas de boucle sur une playlist 404) ;
- code 0 (CORS) → échec immédiat ;
- erreur réseau fatale → `startLoad()` au plus **3 fois** ;
- erreur média fatale → `recoverMediaError()`, puis `swapAudioCodec()` +
  `recoverMediaError()` dans la fenêtre de 3 s, au plus **4 reprises** ;
- au-delà : destruction du lecteur, message `App.PlaybackHlsError` et bouton
  « Réessayer » (nouvelle tentative manuelle, compteurs remis à zéro).

## Licence

`hls.js` 1.7.4 est sous **Apache-2.0**, compatible avec notre GPL-2.0-or-later
(ADR-0004). Aucune ligne de `jellyfin-web` n'est copiée : la référence sert de
spécification de comportement et de valeurs numériques. `hls.js` est ajouté à `NOTICE`.

## Taille et chargement (mesuré au build du 2026-12-03)

| Élément | Poids | Demandé quand |
|---|---|---|
| Chunk `hls.js` (`CCsf8DEd.js`) | 579 037 octets brut, **177 949 octets gzip** | première décision `transcode` |
| Chunk `HlsPlayer` + `hls.ts` (`CmJNS36y.js`) | 41 779 octets brut, **12 463 octets gzip** | ouverture de `HlsPlayer` |
| JS initial (`index.html`, 15 fichiers) | **103 845 octets gzip** | au démarrage |
| Budget JS initial | 124 634 octets gzip (+20 %) | CI |

Le chunk hls.js n'apparaît **ni** dans les `modulepreload` de `index.html` **ni** dans le
manifeste de préchargement de `sw.js` (20 fichiers, vérifié après build). Le bundle
initial reste à sa valeur d'avant l'issue (103 862 octets gzip, écart -17 octets), donc
le budget n'est pas relevé. Un test e2e lit les chunks réellement demandés et vérifie que
la bannière `hls.js version 1.7.4` n'est chargée que sur une lecture HLS, jamais sur une
lecture directe.

## Alternatives écartées

1. **HLS natif uniquement** (`<video src=".m3u8">`) — zéro dépendance, mais Chrome,
   Firefox et Edge de bureau ne lisent pas HLS, et Safari n'offre ni ABR contrôlable ni
   reprise d'erreur programmable. La page ne fonctionnerait que sur une partie des
   navigateurs.
2. **`hls.js/light`** — plus petit, mais la référence utilise le build complet et les
   pistes audio/sous-titres (#34/#35) en dépendent. Le gain ne justifie pas une
   divergence de comportement.
3. **`shaka-player`** — DASH + HLS, très complet, mais nettement plus gros et pensé
   d'abord pour DASH/DRM ; nous n'avons pas de DRM et la référence est hls.js.
4. **`video.js`** — enveloppe UI complète qui embarque hls.js : ajoute des contrôles OSD
   (hors périmètre #37) et un second lecteur à maintenir.
5. **`dash.js`** — lit DASH, pas HLS ; Jellyfin envoie du HLS pour le transcode web.
6. **MSE écrit à la main** — parseur de playlist, démultiplexage TS, contrôle de buffer
   et ABR : c'est exactement le travail de hls.js, hors de portée raisonnable.

## Sécurité

- hls.js reçoit l'URL signée (`ApiKey`) produite par la négociation ; aucune URL n'est
  reconstruite dans le composant.
- Le lecteur n'ouvre que la même origine : aucune requête tierce, aucun CDN, aucun
  `eval` de playlist.
- Le média est rendu par MSE dans un `<video>` ; le JavaScript de la playlist n'est pas
  exécuté.
- Aucune erreur de playlist n'est rendue dans le DOM (message générique), et le jeton de
  l'URL n'apparaît jamais dans le texte de l'état d'erreur.

## Limites assumées

- Pas de contrôles OSD, de sous-titres, de sélection de piste ni de reporting de session
  (#34–#37).
- Pas de LL-HLS : la référence désactive explicitement `lowLatencyMode`.
- Le HLS direct sans durée (`RunTimeTicks` absent) reste sur hls.js même sur Safari,
  comme la référence.
- Une erreur fatale détruit le lecteur ; l'utilisateur doit cliquer « Réessayer ».
  Aucune reprise automatique infinie.

## Condition de réexamen

Réévaluer si l'un de ces points devient réel : chunk hls.js > 250 Ko gzip, besoin de
LL-HLS (activer `lowLatencyMode` et revoir la config), besoin de DRM/EME, abandon de
hls.js par la référence, ou si Safari natif devient le seul moteur nécessaire (suppression
de la dépendance). Toute adoption d'un autre moteur repasse par un ADR avec licence,
taille et preuve de reprise bornée.
