# Dérive de la référence

- Référence : `jellyfin/jellyfin-web`
- Pin : `4be956d` (2026-12-04, version amont `13.0.0`)
- Master : `4be956d` (2026-12-04, version amont `13.0.0`)
- Commits entre les deux : 0
- Généré par `node scripts/parity-drift.mjs` ; ne pas éditer à la main.
- Contrôle : `node scripts/parity-drift.mjs --check` (échoue si le rapport est périmé).

## Synthèse

| Catégorie | Pin | Master | Ajouts | Retraits | Renommés | Modifiés | Manifeste |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Routes | 68 | 68 | 0 | 0 | 0 | 0 | à jour |
| Membres API | 107 | 107 | 0 | 0 | 0 | 0 | à jour |
| Locales | 109 | 109 | 0 | 0 | 0 | 0 | à jour |
| Plugins client | 15 | 15 | 0 | 0 | 0 | 0 | à jour |
| Fichiers | — | 0 | 0 | 0 | 0 | 0 | — |

**Périmètre** : 0 fichier touché, dont 0 dans `src/apps`/`src/components`.

**Impact écran** : aucun fichier ne touche un écran implémenté.

## Commits

Aucun : master est au niveau du pin.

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

- Référence déclarée : `jellyfin/jellyfin-web@4be956d`
- 68 routes au manifeste.
- Contre le pin : 0 manquante, 0 en trop.
- Contre master : 0 manquante, 0 en trop.

## Membres API

Mesure : `apiClient.*` régénéré depuis `src/` de la référence à chaque commit, contre `parity/api.json`.

Les « références chez nous » comptent les occurrences de `.<membre>` dans notre `src/`.

### Ajoutés à la référence (0)

Aucun.

### Retirés de la référence (0)

Aucun.

### Type modifié (0)

Aucun.

### Manifeste `parity/api.json`

- 107 membres au manifeste, 107 au pin mesuré.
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

0 fichier : 0 ajouté, 0 modifié, 0 supprimé, 0 renommé.

- Écrans implémentés : 0
- Autre code : 0
- Bruit (docs, traductions, CI, tests, dépendances) : 0

Légende des statuts : A = ajouté, M = modifié, D = supprimé, R = renommé.

### Écrans implémentés (0)

Aucun.

### Autre code (0)

Aucun.

### Bruit (docs, traductions, CI) (0)

Aucun.

## Limites

- La mesure lit les sources à deux commits sans les compiler : un membre API fourni par le SDK mais jamais appelé dans `src/` n’apparaît pas.
- Le classement des fichiers est une heuristique de chemin. Un utilitaire partagé (`src/scripts/*`, `src/elements/*`) peut impacter un écran sans être classé « écran ».
- `parity/api.json` décrit ce que la référence appelle, pas la surface du serveur : un membre retiré ici peut rester disponible côté Jellyfin.
- Le rapport est lié au couple de commits : il est périmé dès que `master` avance. `--check` échoue alors volontairement.
- Hors ligne, `--offline` mesure sur les refs locales ; si le cache est superficiel et que le pin n’est pas un ancêtre de master, le script échoue avec la commande de rattrapage au lieu de mentir sur le nombre de commits.
