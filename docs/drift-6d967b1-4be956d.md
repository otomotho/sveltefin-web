# Tri de la dérive `6d967b1` → `4be956d` (issue #205, étape 1)

- Pin : `jellyfin/jellyfin-web@6d967b1` (2026-12-01, amont `13.0.0`)
- Master : `4be956d` (2026-12-04, amont `13.0.0`)
- Écart : 22 commits, 47 fichiers — dont **26 fichiers d'écrans** (le périmètre de ce tri)
- Source de la mesure : `parity/drift-report.md`
- Méthode : `git diff --stat 6d967b1 4be956d` puis `git diff 6d967b1 4be956d -- <fichier>`,
  fichier par fichier, dans `/Users/thomo/Documents/sveltefin-web/.cache/jellyfin-web`.
  Les paramètres des sections de l'accueil ont été comparés **à la source des deux commits**
  (`git show <commit>:<fichier>`), pas seulement dans le diff.

Ce document est une **décision** : rien n'est implémenté, le pin ne bouge pas. Il classe les
26 fichiers en A (à suivre), B (refactor sans effet visible) et C (hors périmètre), avec la
preuve dans le diff, l'endroit chez nous et le test qui doit le prouver.

## En tête : ce qui casse réellement chez nous aujourd'hui

### A1 — L'upload d'avatar échoue en HTTP 400 (bug actif, aucun hypothétique)

**Symptôme observé par l'utilisateur aujourd'hui :** depuis `#/userprofile`, cliquer sur
l'avatar, choisir un PNG → la requête `POST /UserImage?userId=…` part avec le corps **binaire**
et `Content-Type: image/*`, le serveur répond **400 Bad Request**, et l'écran affiche
« L'envoi de l'image a échoué ». L'avatar ne change jamais.

**Preuve côté nous :**

- `src/lib/api/domains/users.ts:217-236` → `uploadUserImage` transforme le fichier en
  `file.arrayBuffer()` et l'envoie à `ImageApi.postUserImage`, sans jamais l'encoder en base64.
- `src/lib/profile/UserProfilePage.svelte:141` → `await resolvedClient.uploadUserImage(...)`,
  l'erreur remonte et retire l'aperçu (comportement correct de l'écran).
- Le bug est **invisible dans nos tests** parce qu'ils simulent un succès :
  `tests/unit/profile-api.test.ts:55` attend littéralement les octets bruts
  (`expect(...).toBe('avatar-bytes')`), et `tests/unit/profile-page.test.ts:165` ne vérifie que
  le préfixe du `Content-Type`. Les deux codent le contrat fautif.

**Preuve côté amont (le correctif de la dérive) :**

- Issue `jellyfin/jellyfin-web#8854` : « Uploading of an avatar image in the user profile is
  broken » — `POST /UserImage` renvoie 400 en Firefox 160 **et** en Chromium, serveur 12.4 ;
  cause identifiée dans le fil : « `postUserImage` sends the raw file as `image/*`, but the
  server expects base64 with the file's real type, which the old apiclient sent ».
- PR `jellyfin/jellyfin-web#8861` (commit `8924b4c`) : envoie le **base64** du fichier et pose
  `Content-Type: file.type`. Commentaire du mainteneur serveur dans la PR : « our API requiring
  base64 encoded file uploads for this specific endpoint ».
- Dans la référence au pin, le code faisait exactement ce que nous faisons
  (`postUserImage({ userId, body: file })`) : notre implémentation a fidèlement reproduit le
  bug du pin.

**Correctif attendu (S) :** `readFileAsBase64(file)` (ou `btoa` sur l'`ArrayBuffer`) comme corps,
en-tête `Content-Type: <file.type>`, dans `uploadUserImage`. L'écho de prévisualisation reste
local (data URL), rien à changer à l'écran.

**Tests qui doivent le prouver :**

1. `tests/unit/profile-api.test.ts` — remplacer l'assertion d'octets bruts par la chaîne
   base64 attendue (`avatar-bytes` → `YXZhdGFyLWJ5dGVz`) et vérifier
   `Content-Type: image/png` (type réel, pas `image/*`).
2. `tests/unit/profile-page.test.ts` — lire `await request.text()`, décoder le base64 et
   vérifier que les octets obtenus sont ceux du fichier (et non l'inverse).
3. Contrôle manuel (QA, serveur réel) : uploader un PNG puis recharger `#/userprofile` ;
   l'avatar reste affiché (le serveur ne sait plus décoder), et
   `GET /Users/{id}/Images/Primary` renvoie un PNG valide.

## Tableau des 26 fichiers d'écrans

Légende A/B/C en tête de ce document. « Coût » : S < 1 h, M ≈ une demi-journée, L > 1 j.

### Dashboard (9)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/apps/dashboard/components/widgets/ItemCountsWidget.tsx` | B | Import `Grid` bascule de `@mui/material/Grid` vers le wrapper `@/components/common/Grid` (qui rend **le même** `@mui/material/Grid`) et `Box` remonte. Aucun changement de props ni de rendu. | `src/lib/dashboard/home/widgets/ItemCountsWidget.svelte` | — | — |
| `src/apps/dashboard/features/plugins/api/usePackageInfo.ts` | B | `queryClient.fetchQuery(getPackagesQuery(api))` → `queryClient.query(...)`. Même sémantique (voir la note « `query` vs `fetchQuery` » plus bas). | `src/lib/dashboard/plugins/client.ts` | — | — |
| `src/apps/dashboard/routes/branding/index.tsx` | B | Commit `e13486c` : l'upload passe par `readFileAsBase64` et l'aperçu par `URL.createObjectURL(file)` au lieu d'une data URL ; le loader passe de `ensureQueryData` à `query({ ..., staleTime: 'static' })`. Le base64 était **déjà** envoyé au pin (`dataUrl.split(',')[1]`) : aucune régression corrigée pour nous, l'aperçu est visuellement identique. | `src/lib/dashboard/branding/BrandingPanel.svelte:111` (envoie déjà du base64) et `src/lib/api/domains/branding.ts:74-83` | — | — |
| `src/apps/dashboard/routes/index.tsx` | B | Import `Grid` → wrapper. | `src/lib/dashboard/home/HomePage.svelte` | — | — |
| `src/apps/dashboard/routes/libraries/index.tsx` | B | Import `Grid` → wrapper (déplacement de ligne). | `src/lib/dashboard/libraries/LibrariesPage.svelte` | — | — |
| `src/apps/dashboard/routes/livetv/index.tsx` | B | Import `Grid` → wrapper. | `src/lib/dashboard/livetv/` | — | — |
| `src/apps/dashboard/routes/plugins/index.tsx` | B | Import `Grid` → wrapper ; suppression des commentaires « Legacy Grid is required… » devenus inutiles. Le wrapper conserve explicitement le legacy Grid (même raison : `gap` absent de JMP). | `src/lib/dashboard/plugins/PluginsPage.svelte` | — | — |
| `src/apps/dashboard/routes/plugins/plugin.tsx` | B | Import `Grid` → wrapper. | `src/lib/dashboard/plugins/PluginDetailPage.svelte` | — | — |
| `src/utils/dashboard.js` | B | `getConfigurationResourceUrl` : `currentApiClient().getUrl('web/ConfigurationPage', { name })` → `getApi().getUri('/web/ConfigurationPage', { name })`. Même URL produite (chemin + query), seul le client change ; `getPluginUrl` passe en template string. | `src/lib/dashboard/plugins/model.ts:278-296` (`configurationPageUrl`, déjà en query `name`) | — | — |

### Écrans (2)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/apps/legacy/controllers/list.js` | **C** | Dans la branche `params.type === 'nextup'` de `getItems` : ajout de `StartIndex` et `ParentId: params.parentId`, retrait de `EnableTotalRecordCount: false`. C'est un correctif de pagination **et** de portée de la liste Next Up dédiée. Nous ne l'implémentons pas : la divergence est documentée (`src/lib/router/legacy-urls.ts:509-515`, « `nextup` a un endpoint dédié dans la référence, non repris »). | `src/lib/media-list/` (générique, sans branche `type=nextup`) | — | — |
| `src/components/slideshow/slideshow.js` | B | Retrait de deux `eslint-disable-next-line import/no-unresolved` ; aucune instruction modifiée. | `src/lib/playback/BackdropScreensaver.svelte` | — | — |

### Lecture (6)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/apps/legacy/features/playback/utils/mediaSegmentManager.ts` | **C** | Ajoute un compteur `playbackId` : une réponse `getItemSegments` arrivée après un changement de lecture est ignorée (`if (playbackId === this.playbackId)`), et `onPlaybackStop` remet à zéro segments/état. Correctif de course réel. | **Absent** : aucun support des media segments (`getItemSegments`/`MediaSegmentDto` n'existent pas dans `src/`) | — | — |
| `src/components/playback/displayMirrorManager.ts` | B | `fetchQuery` → `query` uniquement. | Pas de miroir d'écran implémenté (`src/lib/playback/cast.ts` = envoi Cast, pas miroir) | — | — |
| `src/components/playback/skipsegment.ts` | **C** | Trois correctifs : annulation du `requestAnimationFrame` en attente (plus de bouton qui réapparaît après un hide), garde `currentItem`/`RunTimeTicks` nuls (plus de `TypeError` sur `currentItem(this.player).RunTimeTicks`), `clearHideTimeout()` à l'arrêt de lecture. | **Absent** : bouton « passer l'intro/générique » non implémenté | — | — |
| `src/components/themeMediaPlayer.js` | B | `fetchQuery` → `query`. | Média de thème non implémenté ; changement mécanique de toute façon | — | — |
| `src/plugins/comicsPlayer/plugin.js` | B | Retrait de deux `eslint-disable` ; le `import()` de Swiper est inchangé. | `src/lib/books/cbz.ts`, `src/lib/books/PagedReader.svelte` | — | — |
| `src/plugins/htmlVideoPlayer/plugin.js` | B | Migration SDK à comportement constant : préchargement HLS via `axiosInstance.get` au lieu d'`ajax`, polices embarquées via `getUri` au lieu de `getUrl`, `getNamedConfiguration('encoding')` via `SystemApi`, liste de polices de secours via `SubtitleApi.getFallbackFontList`. Mêmes URLs, mêmes données ; `loading.hide()` factorisé dans `.finally`. | `src/lib/playback/hls.ts`, `subtitles.ts`, `ass.ts`, `device-profile.ts` | — | — |

### Layout (2)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/components/router/appRouter.js` | B | `fetchQuery(getItemQuery(...))` → `query(...)` avant `showItem`. | `src/lib/router/Router.svelte` / `match.ts` | — | — |
| `src/scripts/libraryMenu.js` | B | `fetchQuery(getUserViewsQuery(...))` → `query(...)` dans `getUserViews`. | `src/lib/layout/AppDrawer.svelte`, `src/lib/layout/nav.ts` | — | — |

### Routes (1)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/apps/legacy/routes/user/userprofile.tsx` | **A** | Nouvelle implémentation d'upload : `readFileAsBase64(file)` puis `postUserImage({ body: base64 })` avec `Content-Type: file.type`, aperçu par `URL.createObjectURL`. Corrige l'issue #8854 (400 Bad Request). Détail et reproduction en tête de document. | `src/lib/api/domains/users.ts:217-236` + `src/lib/profile/UserProfilePage.svelte:141` | `tests/unit/profile-api.test.ts`, `tests/unit/profile-page.test.ts` (à inverser) + QA serveur réel | **S** |

### Home sections (6)

| Fichier | Cat. | Ce qui change (preuve) | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/components/homesections/homesections.js` | B | Une ligne : `fetchQuery(getUserViewsQuery(...))` → `query(...)`. | `src/lib/home/store.svelte.ts` | — | — |
| `src/components/homesections/sections/activeRecordings.ts` | B | Une ligne : `fetchQuery` → `query`. Section « enregistrements actifs » non implémentée chez nous. | `src/lib/home/sections.ts` (aucune spec pour cette section) | — | — |
| `src/components/homesections/sections/liveTv.ts` | B | Deux lignes : `fetchQuery` → `query` (on now et héros). Section Live TV de l'accueil non implémentée. | `src/lib/home/sections.ts:103-104` (« Live TV … rien à charger ») | — | — |
| `src/components/homesections/sections/nextUp.ts` | B | Une ligne : `fetchQuery` → `query`. **Paramètres identiques** (voir tableau dédié). | `src/lib/home/sections.ts:205-220` | — | — |
| `src/components/homesections/sections/recentlyAdded.ts` | B | Une ligne : `fetchQuery` → `query`. Paramètres identiques. | `src/lib/home/sections.ts:222-232` | — | — |
| `src/components/homesections/sections/resume.ts` | B | Une ligne : `fetchQuery` → `query`. Paramètres identiques. | `src/lib/home/sections.ts:186-203` | — | — |

## `homesections/*` : les paramètres réellement envoyés ne bougent pas

Contrôle fait sur la source aux deux commits (`git show 6d967b1:<fichier>` vs
`git show 4be956d:<fichier>`), pas sur le diff seul. Les constructeurs de requête
(`getNextUpQuery`, `getResumeItemsQuery`, `getLatestMediaQuery`) viennent de modules
**absents des 47 fichiers** : ils sont donc identiques aux deux commits.

| Endpoint | Paramètre | Pin `6d967b1` | Master `4be956d` | Chez nous (`src/lib/home/sections.ts`) |
| --- | --- | --- | --- | --- |
| `getNextUp` | `limit` | `enableOverflow ? 24 : 15` | idem | `HOME_LIMITS.nextUp = 24` (overflow toujours vrai) |
| | `fields` | `PrimaryImageAspectRatio, DateCreated, MediaSourceCount` | idem | `HOME_FIELDS.nextUp = PrimaryImageAspectRatio, DateCreated, Path, MediaSourceCount`¹ |
| | `imageTypeLimit` / `enableImageTypes` | `1` / `Primary,Backdrop,Thumb` | idem | idem |
| | `enableTotalRecordCount` | `false` | idem | `false` |
| | `nextUpDateCutoff` | `toIsoDateOnlyString(oldestDateForNextUp)` | idem | `nextUpCutoff(now, maxDays)` (même calcul local→ISO) |
| | `enableResumable` / `enableRewatching` | `false` / préférence utilisateur | idem | idem |
| `getResumeItems` | `limit` | `enableOverflow ? 12 : 5` | idem | `HOME_LIMITS.resume = 12` |
| | `fields` | `PrimaryImageAspectRatio` | idem | idem |
| | `imageTypeLimit` / `enableImageTypes` | `1` / `Primary,Backdrop,Thumb` | idem | idem |
| | `enableTotalRecordCount` | `false` | idem | `false` |
| | `mediaTypes` | `[ mediaType ]` (`Video`/`Audio`/`Book`) | idem | idem |
| `getLatestMedia` | `limit` | `16` (musique `30`, autres vues 5/9/8 selon layout) | idem | `16` / `30` (musique)² |
| | `fields` | `PrimaryImageAspectRatio, Path` | idem | idem |
| | `imageTypeLimit` / `enableImageTypes` | `1` / `Primary,Backdrop,Thumb` | idem | idem |
| | `parentId` | `view.Id` | idem | idem |

¹ Écart **antérieur au pin** (notre `Path` en plus), pas une dérive de cette fenêtre.
² Nos raffinements 5/9/8 de la référence (`layout tv`, etc.) sont hors de cette fenêtre : le
diff ne les touche pas.

**Conclusion** : sur les 6 fichiers `homesections`, la dérive est **purement mécanique**
(`fetchQuery` → `query`). Aucun paramètre d'appel ne change, donc aucun test paramétrique à
ajouter pour cette fenêtre.

## Note de méthode : `query` vs `fetchQuery`

Les deux commits épinglent `@tanstack/react-query` **5.104.5** (même version dans
`package.json`). Dans cette version, `fetchQuery` est **déprécié** au profit de
`queryClient.query()` : même logique « fetch si périmé, sinon cache », signature d'appel
identique. Les 15 fichiers concernés — 16 appels (`homesections` ×6 fichiers dont `liveTv.ts`
deux fois, `usePackageInfo`, `displayMirrorManager`, `themeMediaPlayer`, `appRouter`,
`libraryMenu`, `settings/userSettings`, `displaySettings`, `homeScreenSettings`,
`autoBackdrops`) — sont donc sans effet observable : c'est la définition de la catégorie B.

## Hors des 26 : trois changements à effet observable

Le rapport classe ces fichiers en « autre code », mais deux d'entre eux changent une décision
visible. Ils ne comptent pas dans le tableau des 26 ; ils sont listés ici pour ne pas les perdre.

| Fichier | Cat. | Ce qui change | Où chez nous | Test | Coût |
| --- | --- | --- | --- | --- | --- |
| `src/scripts/browserDeviceProfile.js` | **A** | (1) MKV : le blocage Firefox passe de **toutes** versions à `firefox && versionMajor < 160` — Firefox 160+ peut lire le MKV en direct (fin du transcodage forcé, cf. jellyfin#15521). (2) `mp2` n'est plus annoncé dans `mkvAudioCodecs` que sur Tizen (Chromium/Firefox ne lisent pas MP2 dans MKV). | `src/lib/playback/device-profile.ts:338` (`if (p.firefox) return false`) et `:634` (`mkvAudioCodecs.push('mp2')` inconditionnel) | `tests/unit/playback-device-profile.test.ts` : Firefox 159 → MKV refusé, Firefox 160 → accepté ; `mp2`+MKV absent hors Tizen | S |
| `src/scripts/keyboardNavigation.js` | **A** | `keyCode 19` mappé sur `Pause` (télécommandes LG webOS 6 : `code` vide ; Samsung Tizen 4/5 : `code` invalide). | `src/lib/input/keymap.ts:81-91` : on ne lit que `event.code` et `event.key`, jamais `keyCode` → la touche pause TV n'arrive pas | `tests/unit/input-keymap.test.ts` : un `KeyboardEvent` `{ keyCode: 19, code: '', key: '' }` doit rendre `pause` | S |
| `src/hooks/useLocale.tsx` | A (mineur) | Garde `isStale` : une réponse `fetchLocale` arrivée après un changement de locale n'écrase plus la locale courante. | Pas de hook équivalent (notre runtime i18n est synchrone par catalogue chargé) — **à vérifier** au moment où on touchera `src/lib/i18n/runtime.ts` | — | S |

Les autres fichiers « autre code » sont B sans ambiguïté : `utils/file.ts` (propage `abort` en
rejet — support du correctif A1), `emby-itemscontainer.js` et `playlistViewer.js` (migration
`ajax`/`getJSON` → `PlaylistApi`, mêmes requêtes ; `getPlaylistItems` n'a simplement plus
`UserId`, le serveur le déduit du jeton), `deleteHelper.js` (`LyricApi.deleteLyrics`),
`editorsidebar.js` (`LibraryApi.getMediaFolders`), `useUserSettings.tsx` (renommage interne
`locale` → `language`), `autoBackdrops.js`, `settings/userSettings.js`, `displaySettings.js`,
`homeScreenSettings.js` (query rename), `browser.js` / `clipboard.js` / `scroller/index.js`
(commentaires `eslint-disable` uniquement).

## Synthèse : ce qu'il faut faire, dans quel ordre

| Ordre | Action | Pourquoi | Coût |
| --- | --- | --- | --- |
| 1 | **Corriger l'upload d'avatar** (base64 + `Content-Type: file.type`) et inverser les deux tests | Bug actif aujourd'hui : 400 Bad Request, avatar jamais remplacé (issue amont #8854, PR #8861) | S |
| 2 | **Aligner `device-profile.ts`** sur Firefox ≥ 160 (MKV) et MP2-dans-MKV Tizen seulement | Décision de lecture visible : plus de transcodage inutile sur Firefox récent ; plus de `mp2` annoncé à tort hors Tizen | S |
| 3 | **Mapper `keyCode 19` → pause** dans `keymap.ts` | Télécommandes TV : bouton pause inopérant | S |
| 4 | Rien à faire pour **22 fichiers B** et **3 fichiers C** | Refactors mécaniques ou écrans non implémentés (documentés) | — |
| 5 | *(Hors de ce ticket)* Bump du pin `→ 4be956d`, régénération `parity/*` | Le bump ne doit pas porter de correction fonctionnelle mêlée ; il attend A1–A3. Au bump, `getNamedConfiguration` sort du manifeste de la **référence** (notre méthode reste : elle appelle le même `GET /System/Configuration/{key}` et sert 10 écrans) | M |

**Décision** : on ne suit pas le pin ici. Les trois A deviennent des tickets de correction
ciblés (A1 est indépendant du bump et peut partir tout de suite) ; les 22 B et 3 C ne demandent
aucune action. Le corps de la référence a changé de 6 lignes utiles (base64, Firefox, keyCode 19)
sur 47 fichiers : c'est une dérive à faible densité, mais elle cache un bug utilisateur réel.

## Ce que ce tri ne dit pas

- Les fichiers hors des 26 et hors de la liste ci-dessus n'ont pas été re-diffés ligne à ligne
  (bruit : docs, traduction `lt-lt`, tests).
- Les 26 fichiers sont classés sur **leur diff**, pas sur un audit complet de l'écran : un
  écart préexistant au pin (ex. notre champ `Path` en plus dans Next Up) n'est pas de la dérive.
- L'effet « aujourd'hui » de A1 a été établi par le rapport amont (#8854) et le contrat serveur,
  pas par un upload contre un serveur réel dans cette session : le contrôle manuel reste à faire
  au moment de la correction.
