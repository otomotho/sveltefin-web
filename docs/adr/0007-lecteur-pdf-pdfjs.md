# ADR-0007 — Lecteur PDF : `pdfjs-dist` chargé à la demande

- **Statut** : accepté
- **Date** : 2026-12-03
- **Portée** : issue 118 (lecteurs PDF et comics CBZ). Complète l'ADR-0006 (EPUB sans
  `epub.js`) ; le CBZ n'introduit aucune dépendance.

## Contexte

Le bouton « Lire » d'un livre doit ouvrir l'EPUB existant, un PDF ou un comics CBZ. Le CBZ
est un ZIP de pages image : le parseur maison de `src/lib/books/zip.ts` suffit, aucune
dépendance nouvelle. Un PDF, en revanche, n'est pas du HTML : il faut un interpréteur de
documents. Le cahier des charges impose le rendu page par page, le zoom, la reprise de page,
et l'absence de bundle initial alourdi.

La référence (`jellyfin-web@6d967b1`, `src/plugins/pdfPlayer/plugin.js`) utilise
`pdfjs-dist`, rend chaque page dans un `<canvas>` avec `isEvalSupported: false`, et retient
le worker `pdf.worker.js` comme asset statique.

## Décision

Adopter **`pdfjs-dist` 6.5.438**, épinglé, et ne l'importer que dans le lecteur :

- `src/lib/books/pdf.ts` garde `import('pdfjs-dist')` **dynamique** ; rien d'autre dans
  l'application ne référence ce module. Vite en fait un chunk séparé, fetché au premier
  `PdfBook.open()`.
- Le worker (`pdf.worker.min.mjs.txt`) et les données embarquées (`standard_fonts/`,
  `wasm/`) sont copiés tels quels dans `build/pdfjs/` par un plugin Vite
  (`vite.config.ts`) et servis par l'app en dev comme en production. Ils sont servis en
  `.txt` : Jellyfin ne sert que les extensions qu'il connaît (`.pfb`, `.icc` et les
  fichiers sans extension répondent 404, ce que le contrôle drop-in vérifie), et un
  worker `.js` serait crawlé comme un chunk de l'app alors que ses imports internes ne
  font pas partie du build. Le worker est donc lu en octets puis instancié en module
  `Blob`, et les données passent par une `BinaryDataFactory` propre à l'app. Aucun CDN,
  aucun `eval`, `isEvalSupported: false` (avis GHSA-wgrm-67xf-hhpq).
- Rendu dans un `<canvas>` : le PDF n'entre jamais dans le DOM de l'application, son
  JavaScript `/OpenAction` et ses actions `/Launch` ne sont pas pris en charge par pdf.js
  et ne peuvent donc pas s'exécuter. `useSystemFonts: false` rend le rendu déterministe :
  les polices base-14 viennent de nos assets, pas de celles du poste.

## Licence

`pdfjs-dist` 6.5.438 est sous **Apache-2.0**, compatible avec notre GPL-2.0-or-later
(ADR-0004). Les fichiers distribués (`build/pdfjs/`) emportent la licence pdf.js
(`LICENSE.pdfjs.txt`) et les licences des polices standard (`LICENSE_FOXIT.txt`,
`LICENSE_LIBERATION.txt`, …), renommées avec une extension `.txt` parce que Jellyfin ne sert
pas les fichiers sans extension. Aucune ligne de `jellyfin-web` n'est copiée : le plugin de
la référence sert de description de comportement.

## Taille et chargement (mesuré au build du 2026-12-03)

| Élément | Poids | Demandé quand |
|---|---|---|
| Chunk `pdfjs-dist` (`B6WRkujM.js`) | 444 Ko brut, **129 Ko gzip** | ouverture du premier PDF |
| Worker `pdf.worker.min.mjs.txt` | 1,2 Mo brut, **370 Ko gzip** | même instant que le chunk |
| `standard_fonts/` | 816 Ko | première page qui utilise une police base-14 |
| `wasm/` | 1,4 Mo | PDF à images JPX/JBIG2 (openjpeg, jbig2) |

Le chunk PDF n'apparaît ni dans l'entrée du site ni dans les `modulepreload` de
`index.html` : seul le nœud détails le référence par un `import()` dynamique. Le bundle
initial reste donc identique à l'EPUB seul ; un test e2e vérifie qu'aucune requête
`pdf.worker` n'est émise avant le clic sur « Lire ».

## Alternatives écartées

1. **Visionneuse PDF native du navigateur** (`<iframe src="blob:">`) — zéro dépendance,
   mais aucune API de page : impossible d'implémenter la reprise de page, le zoom contrôlé
   et les boutons précédent/suivant ; le comportement (et l'exécution de JavaScript PDF)
   dépend du navigateur, ce qui rend la garantie de sandbox invérifiable.
2. **`pdf-lib` / `pdfkit`** — bibliothèques d'écriture de PDF, pas de rendu.
3. **`react-pdf`** — enveloppe React autour de pdf.js : ajoute React et son runtime à une
   application Svelte, sans retirer pdf.js.
4. **Conversion serveur (Jellyfin ou service dédié)** — notre client est un SPA statique
   déposé dans Jellyfin ; il n'y a pas de serveur applicatif à qui demander une image de
   page, et l'API Jellyfin n'expose pas de transcodage PDF.
5. **Écrire un interpréteur PDF** — hors de portée raisonnable (polices, couleurs, images,
   filtres) et dangereux à maintenir ; c'est précisément le travail que pdf.js fait.

## Sécurité

- Rendu canvas uniquement : pas d'`iframe` de contenu PDF, pas de DOM contrôlé par le
  fichier. Les tests de fixture (`trapped.pdf` avec `/OpenAction` JavaScript) vérifient
  qu'aucune variable n'est posée sur `window.parent`.
- `isEvalSupported: false` et worker séparé : l'analyse du document ne s'exécute pas sur le
  thread principal de l'application.
- Assets et worker sont servis depuis `/web/pdfjs/` (même origine) ; la CSP de l'application
  n'autorise aucun domaine tiers, et le lecteur n'ajoute aucune requête réseau au-delà de
  ces fichiers locaux.
- Le worker est créé avec `new Worker(url, { type: 'module' })` sur une URL statique
  fournie par notre build, jamais depuis le contenu du fichier.

## Limites assumées

- Pas de `cmaps/` Adobe (PDF CJK avec polices CID) et pas de profil ICC externe : les
  glyphes CJK peuvent manquer et les couleurs CMJN utilisent le profil sRGB par défaut. À
  ajouter si un PDF concerné devient réel.
- Pas de sélection de texte, de recherche, de liens cliquables, de formulaires ni
  d'annotations : le rendu est une image fidèle de la page, comme la référence.
- Pas de PDF chiffré/DRM sans mot de passe ; l'erreur de pdf.js remonte en état d'erreur
  propre.
- Le zoom est un facteur d'ajustement (0,5 → 3), pas un zoom libre ni un pincement tactile
  natif ; les boutons et le clavier `+`/`-`/`0` couvrent le besoin de l'issue.

## Condition de réexamen

Réévaluer si l'un de ces points devient réel : chunk pdf.js > 200 Ko gzip (hors worker),
besoin de texte sélectionnable/recherche, PDF CJK fréquents (ajouter `cmaps/`), besoin d'un
rendu sans worker (CSP stricte interdisant `worker-src`), ou abandon de `pdfjs-dist` par
Mozilla. Toute adoption d'une autre bibliothèque repasse par un ADR avec licence, taille et
preuve de sandbox.
