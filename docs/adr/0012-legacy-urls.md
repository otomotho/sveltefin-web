# ADR-0012 — Compatibilité des URLs legacy : écarts assumés

- **Statut** : accepté
- **Date** : 2026-12-04
- **Contexte** : l'issue #70 impose qu'aucune URL de `jellyfin-web@6d967b1` ne casse.
  La table de correspondance complète est `docs/legacy-routes.md` ; sa source machine
  est `src/lib/router/legacy-urls.ts`. Cet ADR liste ce qui **résout** mais ne se
  comporte pas exactement comme la référence.

## Décision

Toute URL legacy listée dans la table résout vers un écran ou une redirection. Les
écarts ci-dessous sont assumés et testés : ils ne doivent jamais produire d'écran
blanc, de boucle ou de perte de query.

### 1. `details` : seuls les items réels (`?id=`) sont rendus

La référence construit des items virtuels pour quatre paramètres alternatifs :

| Query             | Objet construit par `itemDetails/index.js` |
| ----------------- | ------------------------------------------ |
| `?genre=`         | `getGenre`                                 |
| `?musicgenre=`    | `getMusicGenre`                            |
| `?musicartist=`   | `getPerson` (artiste)                      |
| `?seriesTimerId=` | `getLiveTvSeriesTimer`                     |

Chez nous, `#/details` exige un `?id=` et rend un état d'erreur explicite sinon.
Ces URLs restent **valides** (pas de fallback, pas de blanc), mais n'affichent pas
l'item virtuel.

**Pourquoi** : ces sélecteurs exigent de fabriquer un `BaseItemDto` synthétique et de
router plusieurs sections de détail ; les mêmes données sont accessibles par
`#/search` et `#/list`. Le coût dépasse la valeur d'un favori de genre.

**Conséquence / mitigation** : un favori `#/details?genre=…` affiche « élément
introuvable ». Si le besoin revient, l'écran `details` peut recevoir ces paramètres
sans changer le routeur, ou le routeur peut les rediriger vers `#/list` une fois le
filtrage par genre exposé en query.

### 2. `list` : les types et filtres avancés ne sont pas typés

Le manifeste ne type que `id`, `type`, `parentId`, `serverId`. La référence lit en
plus `genreId`, `musicGenreId`, `studioId`, `personId`, `artistId`, `tag`,
`IsMovie`, `IsSeries`, `IsNews`, `IsSports`, `IsKids`, `IsAiring`, `IsFavorite`, et
des types spéciaux (`nextup`, `Recordings`, `Programs`, `favoritemovies`).

**Décision** : la query est **conservée brute** dans le hash (aucune perte) mais
`ListPage` ne construit sa requête qu'à partir de `parentId` et `type`. Les types
spéciaux peuvent produire une liste vide ou une erreur discriminée du client API.

**Pourquoi** : `nextup`, `Recordings` et `Programs` utilisent des endpoints dédiés
(`getNextUp`, `getLiveTvRecordings`, `getLiveTvPrograms`) et des filtres Live TV hors
périmètre de M7 ; les reproduire partiellement serait une fausse parité.

**Conséquence** : ces liens profonds ne cassent pas le routeur, mais leur contenu
n'est pas garanti. Un futur besoin doit être traité comme une extension de
`src/lib/api/` (même pipeline `run()`), pas comme un contournement d'URL.

### 3. Onglets internes non portés par l'URL

`home`, `movies`, `tv`, `music` et `livetv` chargent leurs onglets depuis l'état du
composant ; `?tab=` n'est lu que pour `#/livetv?tab=guide`. Un lien
`#/movies?tab=3` ouvre la grille Films (onglet par défaut), pas Collections.

**Pourquoi** : la référence elle-même ne reconstruit l'onglet que pour
`livetv?tab=guide` ; les autres onglets sont un état d'interface non partageable.
Reporter l'onglet dans l'URL serait une divergence **en plus**, pas une parité.

### 4. `serverId` : conservé, ignoré

`#/details?…&serverId=` et `#/list?…&serverId=` sont acceptés et restent dans le
hash, mais la session résout toujours le serveur actif (mono-serveur côté client).

**Conséquence** : un favori visant un autre serveur ouvre l'équivalent sur le serveur
courant. Si le multi-serveur arrive, la résolution de session devra lire ce paramètre
au lieu de l'ignorer.

### 5. `metadata` : entrée par `?id=`, pas par barre latérale

La référence (`edititemmetadata.js`) édite l'item sélectionné dans la barre latérale
et ignore la query. Nous acceptons `#/metadata?id=` (route auxiliaire) comme entrée
directe. Un lien legacy sans `id` ouvre l'éditeur sans sélection, sans erreur.

### 6. `selectServer?showuser=1`

La référence n'en fait qu'une classe CSS (`libraryPage` / `standalonePage`) pour
intégrer la page dans le flux. Notre écran de sélection a une mise en page unique :
le paramètre est conservé mais sans effet visuel.

### 7. Écrans encore en placeholder

`#/forgotpassword` et `#/forgotpasswordpin` résolvent vers `RoutePlaceholder`
(titre + query typée), jamais vers un écran blanc. Ce ne sont pas des divergences
définitives : ce sont les deux écrans de session restant à livrer.

### 8. Extension : alias `wizard<étape>` sans `.html`

La référence ne redirige que `wizard<étape>.html`. `appRouter.js` liste pourtant
`/wizardstart`, `/wizarduser`, etc. dans `PUBLIC_PATHS` : nous les redirigeons vers
`#/wizard/<étape>` pour les favoris antérieurs. C'est une **extension de
compatibilité**, pas un écart de parité ; elle est sans effet sur les URLs déjà
valides.

### 9. Suffixe `.html` : normalisation silencieuse

La référence logue un `console.warn` de dépréciation. Notre normalisation est
silencieuse (aucune erreur console sur les écrans livrés, exigence de `DESIGN.md`).
Le comportement observable (URL remplacée, query conservée) est identique.

## Conséquences générales

- Aucune URL de la table ne tombe en fallback : le test
  `tests/unit/legacy-routes.test.ts` itère sur **134 entrées** et échoue si l'une
  n'est « ni écran, ni redirection ».
- Les alias ne forment pas de chaîne (test dédié) : `#/dashboard/plugins/catalog`
  et `#/wizard<étape>` sont des cibles terminales, donc pas de boucle.
- Le routeur reste hash-only (ADR-0001) : aucune URL legacy n'ouvre un chemin
  SvelteKit.
- **Rollback** : retirer `LEGACY_PATH_ALIASES` et l'appel `legacyAliasFor` de
  `normalize.ts` annule les nouvelles redirections sans toucher aux routes ; la
  table et les tests sont additifs.
