# Dérive de la référence

- Référence : `jellyfin/jellyfin-web`
- Pin : `6d967b1` (2026-12-01, version amont `13.0.0`)
- Master : `4be956d` (2026-12-04, version amont `13.0.0`)
- Commits entre les deux : 22
- Généré par `node scripts/parity-drift.mjs` ; ne pas éditer à la main.
- Contrôle : `node scripts/parity-drift.mjs --check` (échoue si le rapport est périmé).

## Synthèse

| Catégorie | Pin | Master | Ajouts | Retraits | Renommés | Modifiés | Manifeste |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Routes | 68 | 68 | 0 | 0 | 0 | 0 | à jour |
| Membres API | 108 | 107 | 0 | 1 | 0 | 0 | à jour |
| Locales | 109 | 109 | 0 | 0 | 0 | 0 | à jour |
| Plugins client | 15 | 15 | 0 | 0 | 0 | 0 | à jour |
| Fichiers | — | 47 | 1 | 0 | 0 | 46 | — |

**Périmètre** : 47 fichiers touchés, dont 25 dans `src/apps`/`src/components`.

**Impact écran** : 26 fichiers touchent un écran que nous implémentons (dashboard 9, home sections 6, lecture 6, écrans 2, layout 2, routes 1). C'est la dérive qui coûte.

## Commits

<details>
<summary>22 commits</summary>

| Commit | Sujet |
| --- | --- |
| `4be956d` | Backport pull request #8806 from jellyfin-web/release-12.z |
| `7a551eb` | Merge pull request #8861 from thornbill/fix-avatar-upload |
| `0a3df63` | Backport pull request #8859 from jellyfin-web/release-12.z |
| `b10b9e2` | Backport pull request #8844 from jellyfin-web/release-12.z |
| `9262668` | Backport pull request #8823 from jellyfin-web/release-12.z |
| `4ea5aff` | Backport pull request #8588 from jellyfin-web/release-12.z |
| `b66503f` | Merge pull request #8862 from thornbill/deprecated-fetch-query |
| `996dbc3` | Merge pull request #8863 from thornbill/rip-apiclient-6 |
| `e69c4fd` | Merge remote-tracking branch 'upstream/master' into deprecated-fetch-query |
| `8fd95e1` | Translated using Weblate (Lithuanian) Translation: Jellyfin/Jellyfin Web Translate-URL: https://translate.jellyfin.org/projects/jellyfin/jellyfin-web/lt/ |
| `f9c8b3d` | Fix plugin page casing and items container refresh context |
| `6624e2c` | Suppress deprecated warnings |
| `3a31627` | Add Grid wrapper component |
| `c07b25c` | Sort imports |
| `82e902e` | Remove additional ajax usage |
| `c732553` | Remove additional getURL usages |
| `d68d49e` | Suppress Grid deprecation warnings |
| `7d5049a` | Fix toThrowError deprecations |
| `06f657e` | Fix swiper unresolved import warnings |
| `3df66b9` | Fix query client deprecations |
| `8924b4c` | Fix base64 encoding user images for upload |
| `e13486c` | Refactor branding page to use file utils |

</details>

## Routes

Mesure : `src/apps/*/routes/**` et `routes.ts` de la référence à chaque commit, contre `src/lib/router/routes.manifest.json`.

### Ajoutées à la référence (0)

Aucun.

### Retirées de la référence (0)

Aucun.

### Renommées (0)

Aucun.

### Modifiées (même chemin) (0)

Aucun.

### Manifeste `src/lib/router/routes.manifest.json`

- Référence déclarée : `jellyfin/jellyfin-web@6d967b1`
- 68 routes au manifeste.
- Contre le pin : 0 manquante, 0 en trop.
- Contre master : 0 manquante, 0 en trop.

## Membres API

Mesure : `apiClient.*` régénéré depuis `src/` de la référence à chaque commit, contre `parity/api.json`.

Les « références chez nous » comptent les occurrences de `.<membre>` dans notre `src/`.

### Ajoutés à la référence (0)

Aucun.

### Retirés de la référence (1)

| Membre | Type | Fichiers appelants | Références chez nous |
| --- | --- | --- | --- |
| `getNamedConfiguration` | method | 1 | 10 |

### Type modifié (0)

Aucun.

### Manifeste `parity/api.json`

- 108 membres au manifeste, 108 au pin mesuré.
- Manquants au manifeste : aucun.
- En trop : aucun.
- Divergents (type ou fichiers) : aucun.

Un membre retiré de la référence sort du périmètre que la référence appelle ; il n’est pas retiré du serveur Jellyfin pour autant.

## Locales

Mesure : `src/strings/*.json` de la référence à chaque commit, contre notre `src/strings`.

### Ajoutées à la référence (0)

Aucun.

### Retirées de la référence (0)

Aucun.

### Locales livrées (`src/strings`)

- 109 locales livrées.
- Contre le pin : 0 manquante, 0 en trop.
- Contre master : 0 manquante, 0 en trop.

## Plugins client

Mesure : `config.json.plugins` de la référence à chaque commit, contre `parity/plugins.json`.

### Ajoutés à la référence (0)

Aucun.

### Retirés de la référence (0)

Aucun.

### Renommés (0)

Aucun.

### Modifiés (0)

Aucun.

### Manifeste `parity/plugins.json`

- 15 plugins au manifeste, 15 au pin mesuré.
- Manquants : aucun.
- En trop : aucun.
- Divergents : aucun.

## Fichiers

47 fichiers : 1 ajouté, 46 modifiés, 0 supprimé, 0 renommé.

- Écrans implémentés : 26
- Autre code : 17
- Bruit (docs, traductions, CI, tests, dépendances) : 4

Légende des statuts : A = ajouté, M = modifié, D = supprimé, R = renommé.

### Écrans implémentés (26)

| Statut | Fichier | Zone |
| --- | --- | --- |
| M | `src/apps/dashboard/components/widgets/ItemCountsWidget.tsx` | dashboard |
| M | `src/apps/dashboard/features/plugins/api/usePackageInfo.ts` | dashboard |
| M | `src/apps/dashboard/routes/branding/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/libraries/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/livetv/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/plugins/index.tsx` | dashboard |
| M | `src/apps/dashboard/routes/plugins/plugin.tsx` | dashboard |
| M | `src/apps/legacy/controllers/list.js` | écrans |
| M | `src/apps/legacy/features/playback/utils/mediaSegmentManager.ts` | lecture |
| M | `src/apps/legacy/routes/user/userprofile.tsx` | routes |
| M | `src/components/homesections/homesections.js` | home sections |
| M | `src/components/homesections/sections/activeRecordings.ts` | home sections |
| M | `src/components/homesections/sections/liveTv.ts` | home sections |
| M | `src/components/homesections/sections/nextUp.ts` | home sections |
| M | `src/components/homesections/sections/recentlyAdded.ts` | home sections |
| M | `src/components/homesections/sections/resume.ts` | home sections |
| M | `src/components/playback/displayMirrorManager.ts` | lecture |
| M | `src/components/playback/skipsegment.ts` | lecture |
| M | `src/components/router/appRouter.js` | layout |
| M | `src/components/slideshow/slideshow.js` | écrans |
| M | `src/components/themeMediaPlayer.js` | lecture |
| M | `src/plugins/comicsPlayer/plugin.js` | lecture |
| M | `src/plugins/htmlVideoPlayer/plugin.js` | lecture |
| M | `src/scripts/libraryMenu.js` | layout |
| M | `src/utils/dashboard.js` | dashboard |

### Autre code (17)

| Statut | Fichier | Zone |
| --- | --- | --- |
| A | `src/components/common/Grid.tsx` | code |
| M | `src/components/displaySettings/displaySettings.js` | code |
| M | `src/components/homeScreenSettings/homeScreenSettings.js` | code |
| M | `src/elements/emby-itemscontainer/emby-itemscontainer.js` | code |
| M | `src/hooks/useLocale.tsx` | code |
| M | `src/hooks/useUserSettings.tsx` | code |
| M | `src/lib/scroller/index.js` | code |
| M | `src/scripts/autoBackdrops.js` | code |
| M | `src/scripts/browser.js` | code |
| M | `src/scripts/browserDeviceProfile.js` | code |
| M | `src/scripts/clipboard.js` | code |
| M | `src/scripts/deleteHelper.js` | code |
| M | `src/scripts/editorsidebar.js` | code |
| M | `src/scripts/keyboardNavigation.js` | code |
| M | `src/scripts/playlistViewer.js` | code |
| M | `src/scripts/settings/userSettings.js` | code |
| M | `src/utils/file.ts` | code |

### Bruit (docs, traductions, CI) (4)

| Statut | Fichier | Zone |
| --- | --- | --- |
| M | `CONTRIBUTORS.md` | docs |
| M | `src/strings/lt-lt.json` | traductions |
| M | `src/utils/events.test.ts` | tests |
| M | `src/utils/fetch.test.ts` | tests |

## Limites

- La mesure lit les sources à deux commits sans les compiler : un membre API fourni par le SDK mais jamais appelé dans `src/` n’apparaît pas.
- Le classement des fichiers est une heuristique de chemin. Un utilitaire partagé (`src/scripts/*`, `src/elements/*`) peut impacter un écran sans être classé « écran ».
- `parity/api.json` décrit ce que la référence appelle, pas la surface du serveur : un membre retiré ici peut rester disponible côté Jellyfin.
- Le rapport est lié au couple de commits : il est périmé dès que `master` avance. `--check` échoue alors volontairement.
- Hors ligne, `--offline` mesure sur les refs locales ; si le cache est superficiel et que le pin n’est pas un ancêtre de master, le script échoue avec la commande de rattrapage au lieu de mentir sur le nombre de commits.
