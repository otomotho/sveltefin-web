# 0014 — Cible navigateurs basse, `es-check` et polyfills minimaux

- Statut : accepté
- Date : 2026-12-04
- Issue : #73

## Contexte

L'objectif est de sortir un bundle qui tourne là où `jellyfin-web@6d967b1` tourne encore.
Sa `browserslist` (reprise à l'identique dans `package.json`) descend très bas :

```json
[
	"last 2 Firefox versions",
	"last 2 Chrome versions",
	"last 2 ChromeAndroid versions",
	"last 2 Safari versions",
	"iOS > 10",
	"last 2 Edge versions",
	"Chrome 27",
	"Chrome 38",
	"Chrome 47",
	"Chrome 53",
	"Chrome 56",
	"Chrome 63",
	"Edge 18",
	"Firefox ESR"
]
```

Sa chaîne Babel (`@babel/preset-env` + `core-js` 3) transpile en ES5 et `es-check` vérifie
`es5` sur `./dist/**/*.js`, avec trois exclusions (workers pdf.js/libass). Cette architecture
n'est pas reproductible ici : Svelte 5 compile vers du code ES2015+, Vite produit des chunks
en modules ES avec `import.meta` et `import()` (syntaxe ES2020), et esbuild n'a pas de
descente ES5. `es-check es2019` échoue donc sur tout projet SvelteKit, quelle que soit la
configuration : les 10 fichiers en échec au premier essai pointaient tous sur `import.meta`.

## Décision

### Plancher syntaxique : ES2020 vérifié, ES2019 pour les expressions

- `build.target: 'es2019'` dans `vite.config.ts` : esbuild downlevelise `?.`, `??`,
  les champs de classe et le reste des expressions ES2020.
- `bun run es:check` = `es-check es2020 --module "build/**/*.js"` sur **tous** les chunks
  de `build/` : aucun chunk ne doit dépasser la syntaxe ES2020. C'est le plancher réel
  du format de sortie (imports dynamiques), pas un choix de confort.
- L'étape est ajoutée au job CI `build`, après le build et avant le budget : un chunk qui
  régresse fait échouer la CI.

Comme `?.`/`??` sont valides en ES2020, `es-check` ne peut pas les détecter ; c'est
`build.target: 'es2019'` qui garantit leur transpilation (vérifié : plus aucune occurrence
réelle dans `build/`, seulement deux faux positifs `x?.5` dans des ternaires minifiés).

### Matrice effective

| Élément                                        | Plancher                                         |
| ---------------------------------------------- | ------------------------------------------------ |
| Syntaxe des chunks                             | ES2020 — Chrome/Edge 80, Firefox 72, Safari 13.1 |
| `Intl.RelativeTimeFormat`, `dateStyle`, `unit` | Safari 14.1, Firefox ESR 78+, Chrome 80          |
| Polyfills de ce lot                            | Chrome 73+, Safari 12.1+                         |

La liste de la référence va jusqu'à Chrome 27 / iOS 10 ; cette parité-là est
**impossible** sans une chaîne Babel/ES5 dédiée, donc hors périmètre. La cible minimale
déclarée et testée est **Chromium 80+, Firefox ESR 78+, Safari 14.1+**.

### Polyfills (cinq fonctions, rien de plus)

Uniquement des fonctions réellement appelées par `src/` et absentes de la cible. Chacune
n'est installée que si elle manque (aucune native remplacée) par `installPolyfills()`,
appelé en tête de `hooks.client.ts` avant le premier module applicatif :

| Fonction                      | Native à partir de | Usage dans le code                  |
| ----------------------------- | ------------------ | ----------------------------------- |
| `Object.hasOwn`               | Chrome 93          | routeur, préférences, dashboard     |
| `Array.prototype.at`          | Chrome 92          | routeur, avatar, dialogues          |
| `String.prototype.replaceAll` | Chrome 85          | i18n, lecteur EPUB, session         |
| `Promise.allSettled`          | Chrome 76          | stores dashboard, connexion, grille |
| `String.prototype.matchAll`   | Safari 12.1        | lecteur EPUB                        |

Volontairement **non** polyfillés :

- `Intl.DisplayNames` (Chrome 81) : `DetailsTracks.svelte` est déjà protégé par un
  `try/catch` et retombe sur le code de langue ; embarquer des données CLDR coûterait
  plus cher que le repli.
- `structuredClone` : uniquement utilisé par `pdfjs-dist` 6, qui exige de toute façon un
  navigateur bien plus récent. La visionneuse PDF reste hors de la cible basse
  (limite assumée) ; le reste de l'application n'en dépend pas.

Pas de `core-js` global.

### Coût mesuré (gzip niveau 9, `build/index.html`, bundle initial seulement)

| État                                   | JS initial    | CSS initial   | Écart JS       |
| -------------------------------------- | ------------- | ------------- | -------------- |
| `origin/main` (référence de la mesure) | 150 828 o     | 4 814 o       | —              |
| après `build.target: 'es2019'`         | 159 394 o     | 4 832 o (+18) | +8 566 o       |
| après polyfills                        | 160 139 o     | 4 832 o       | +745 o         |
| total vs `origin/main`                 | **160 139 o** | 4 832 o       | **+9 311 o**   |
| budget CI (inchangé)                   | 177 264 o     | 5 781 o       | marge 17 125 o |

Répartition explicite du surcoût :

- **+8 566 o (5,7 % du bundle initial) pour le downlevel de `target: 'es2019'`** : c'est le
  prix du passage d'ES2020 à ES2019 pour les expressions (`?.`, `??`, champs de classe,
  littéraux…), sur tous les chunks initiaux. Les chunks chargés à la demande en portent
  aussi le coût, hors de cette mesure et du budget.
- **+745 o (0,5 %) pour les cinq polyfills**, y compris les `Object.defineProperty` de
  garde.
- **Total +9 311 o, soit +6,2 %**, absorbé par le budget `+20 %` existant : aucun rebasage.

Pourquoi ne pas rester à `es2020` sans downlevel : cela économiserait les 8 566 o, mais
laisserait `?.` et `??` dans le bundle, syntaxe absente de Safari 13.1 et de Chrome < 80.
La référence vise Chrome 27 et Edge 18 : toute descente va donc dans le bon sens, et
`es2019` est le maximum que Svelte 5 + esbuild savent produire. Les 8 566 o achètent un
palier navigateur de plus ; les 745 o couvrent les fonctions manquantes. Le choix est
assumé, chiffré et documenté ici plutôt que subi.

## Vérification

- `bun run es:check` : 243 fichiers, « All files are ES11 compatible ».
- `tests/unit/polyfills.test.ts` : chaque polyfill est exercé avec sa native supprimée
  (descripteurs restaurés après chaque test) et ne remplace jamais une implémentation
  présente.
- `tests/e2e/legacy-browsers.e2e.ts` : les cinq natives sont supprimées avant le premier
  script de page ; le bundle démarre, les polyfills sont installés et le parcours
  connexion → accueil ne produit aucune `pageerror`. Sans les polyfills, le test échoue
  (frontière d'erreur « An unexpected error occurred »).

## Limites

- Pas de support ES5 : Chrome 27, Edge 18, iOS 10 de la liste de référence ne sont pas
  couverts.
- La visionneuse PDF (pdf.js 6) exige un navigateur moderne au-delà de cette cible.
- `es-check` ne détecte pas les fonctions (seulement la syntaxe) : les polyfills restent
  la garantie runtime, couverte par les tests ci-dessus.
