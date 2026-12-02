# ADR-0006 — Lecteur EPUB sans `epub.js` : parseur minimal et iframe isolée

- **Statut** : accepté
- **Date** : 2026-12-03
- **Portée** : issue #24 (bibliothèque de livres et lecteur EPUB). PDF et CBZ restent
  hors périmètre (#118).

## Contexte

`jellyfin-web@6d967b1` ouvre les livres avec `epubjs` 0.3.93
(`src/plugins/bookPlayer/plugin.js`) : pagination par rendition, table des matières
(`BookToc`), thèmes et tailles de police, reprise par pourcentage
(`startPositionTicks / 10000000`). Le contenu du livre est non fiable : il doit être rendu
dans un contexte qui ne peut ni exécuter de script, ni appeler le réseau, ni toucher au
DOM de l'application.

## Décision

Écrire le lecteur dans `src/lib/books/` **sans dépendance nouvelle** :

- `epub.ts` : lecture ZIP (répertoire central + `DecompressionStream('deflate-raw')`),
  OPF (manifeste, spine, métadonnées), table des matières EPUB3 (`nav.xhtml`) avec repli
  EPUB2 (`toc.ncx`), chapitres et images locales ;
- expurgation systématique du HTML : `script`, `iframe`, `object`, `embed`, formulaires,
  attributs `on*`, `srcdoc`, liens `javascript:`, ressources distantes ; images locales
  converties en `blob:` ;
- `document.ts` : document du chapitre avec **CSP** `default-src 'none'` (images `blob:` /
  `data:`, styles inline uniquement) ;
- `BookReader.svelte` : iframe `sandbox="allow-same-origin"` **sans `allow-scripts`**,
  pagination par colonnes CSS, table des matières, taille de police, thème clair/sombre,
  plein écran, clavier (`←`/`→`, `J`/`K`, `Échap`), reprise de position.

## Licence

- `epubjs` 0.3.93 est sous **BSD-2-Clause**, compatible avec notre GPL-2.0-or-later
  (ADR-0004). La licence n'est donc pas le motif du refus.
- Le code écrit ici est couvert par la GPL-2.0-or-later du projet ; aucune ligne de
  `jellyfin-web` n'est copiée (comportement de référence seulement).

## Taille et chaîne de dépendances

| Option | Poids | Remarque |
|---|---|---|
| `epubjs` 0.3.93 | 6,4 Mo décompressé, ~220 Ko minifié | 10 dépendances transitives : `jszip`, `lodash`, `localforage`, `core-js`, `@xmldom/xmldom`, `marks-pane`, `path-webpack`… |
| `@lingo-reader/epub-parser` 0.4.7 | ~162 Ko | Parseur seul : il faudrait quand même un moteur de rendu et une pagination |
| `foliate-js` 1.0.1 | moteur complet | Surdimensionné pour une route EPUB d'un client web |
| Parseur maison (`src/lib/books`) | ~30 Ko de source | Zéro dépendance transitive, surface d'audit réduite |

`epubjs` n'a pas de release depuis 2022 ; `core-js` et `lodash` imposent une surface de
mise à jour sans rapport avec le besoin (lire un chapitre et tourner une page).

## Alternatives écartées

1. **`epubjs` 0.3.93, comme la référence** — le rendu et la sandbox par défaut sont bons
   (`allow-same-origin` sans `allow-scripts`), mais la bibliothèque est figée, embarque
   10 dépendances et son API expose des options (`allowScriptedContent`, locations, CFI)
   que nous n'utilisons pas. La sécurité demandée est plus simple à prouver avec notre
   propre expurgateur + CSP.
2. **`@lingo-reader/epub-parser`** — résout le ZIP et l'OPF, pas l'affichage, la
   pagination ni la reprise ; cela ajoute une dépendance sans retirer le travail critique.
3. **`foliate-js`** — moteur de lecture complet (fixed-layout, CFI, annotations) dont nous
   n'avons pas besoin en M2 ; l'adopter maintenant serait une dette de configuration.
4. **`jszip` seul** — même limite que (2), et `DecompressionStream` est natif dans les
   navigateurs ciblés.

## Sécurité

- Le HTML du chapitre est parsé puis expurgé avant sérialisation ; un test de fixture
  contient `<script>`, un `onerror` inline et un lien `javascript:` et vérifie qu'aucun ne
  survit (`tests/unit/books-epub.test.ts`).
- L'iframe porte `sandbox="allow-same-origin"` sans `allow-scripts` ; le parent y accède
  uniquement pour mesurer et faire défiler les colonnes. La CSP du document coupe scripts,
  formulaires, médias et réseau.
- E2E : le livre de fixture tente `window.parent.__epubScriptExecuted = true` et
  `__epubInlineHandler` ; les deux restent `undefined`, et l'attribut `sandbox` est
  vérifié (`tests/e2e/books.e2e.ts`).
- Aucune URL distante n'est conservée : images `blob:`/`data:`, `url()` de CSS résolu ou
  remplacé par `none`, liens internes neutralisés.

## Limites assumées

- EPUB **sans DRM** uniquement (un `META-INF/encryption.xml` avec `EncryptedData` donne
  une erreur `protected`) ; EPUB2 et EPUB3 avec `nav.xhtml`/`toc.ncx` sont couverts.
- Pas de fixed-layout, de comics ni de PDF (#118) ; pas de CFI (la position est
  chapitre + page + pourcentage de caractères du chapitre).
- Les polices embarquées et l'obfuscation de polices ne sont pas gérées ; le lecteur
  utilise la pile serif du système.
- Le serveur ne reçoit pas encore la progression : notre couche API n'expose pas
  l'écriture de `UserData.PlaybackPositionTicks`. La source de vérité est locale
  (`bookPlayerProgress`, indexée par identifiant de livre, dans l'esprit de
  `comicsPlayerSettings`) ; `PlaybackPositionTicks` sert seulement de repli à la première
  ouverture.

## Condition de réexamen

Adopter une bibliothèque (réévaluer `epubjs`, `foliate-js` ou un successeur maintenu) si
l'un de ces besoins devient réel : fixed-layout/comics, précision CFI, annotations,
polices embarquées, ou si le parseur maison dépasse le budget de maintenance (bugs de
rendu CSS récurrents). Toute adoption repasse par un ADR avec licence, taille, alternatives
et preuve de sandbox.
