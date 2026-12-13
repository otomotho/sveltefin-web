# Maquette — kit d'interface aligné sur les Apple HIG

Page autonome qui rejoue **chaque élément d'interface** de sveltefin (boutons, champs,
sélecteurs, cartes, listes, navigation, surcouches, états, OSD) avec les règles HIG
appliquées et les valeurs mesurées. Sert de référence avant de porter les composants.

## Ouvrir

```bash
python3 -m http.server 8765
# http://127.0.0.1:8765/design/kit.html
```

`kit-dark.png` et `kit-light.png` sont les captures de référence (1280 px, page entière).

## Pourquoi hors du routeur

Le routeur de l'application est généré depuis `jellyfin-web`
(`src/lib/router/routes.manifest.json`) et `scripts/generate-routes.mjs --check` échoue
si le manifeste et le registre divergent. Une route `/design` dans le cœur casserait
cette garde de parité. La maquette est donc une page statique **qui parle les mêmes
tokens** que `src/lib/styles/tokens.css` : le portage est un copier-coller de valeurs,
pas une réécriture de vocabulaire.

## Défauts mesurés dans l'existant, corrigés ici

| Constat | Mesure | Correction |
|---|---|---|
| Bordure de champ et de bouton secondaire | `rgba(255,255,255,.12)` sur `#202020` = **1,45:1** | jeton `--color-border-control` à 34 % = **3,09:1** (exigence 3:1 pour un élément non textuel porteur d'information) |
| Bouton lecture sur une affiche sombre | fond à 78 % de la couleur de page : il disparaît | matériau clair (blanc 90 %) + glyphe sombre, indépendant de l'image |
| Barre de progression | passait **sous** le bouton lecture | collée au bord bas de l'affiche, bouton remonté à 12 px |
| Iconographie | glyphes `★ ▶ ⚙ ♥` rendus en emoji par la police système (couleur, taille et alignement imprévisibles) | un sprite SVG unique, tracé 2 px, grille 24 |

Trois jetons ajoutés : `--color-border-control`, `--color-success`, `--shadow-1/2/3`
(le repo n'avait que `--shadow-card`).

## Couverture

| Section de la page | Source HIG |
|---|---|
| Boutons (5 styles × 5 états) | `buttons.md` : 44×44 pt, état pressé, style ≠ taille, jamais destructif en primaire |
| Champs (texte, mot de passe, select, recherche) | `text-fields.md` : label visible, aide dessous, erreur qui remplace l'aide |
| Cases, radios, interrupteurs, segmenté, slider | `toggles.md`, `segmented-controls.md`, `sliders.md` |
| Carte de média | `collections.md` : une cible par carte, titre 2 lignes, méta 1 ligne |
| Listes et lignes de réglage | `lists-and-tables.md` : ligne entière = cible, 56 px |
| Navigation (sidebar, onglets, fil d'Ariane) | `tab-bars.md`, `sidebars.md` : naviguer ≠ agir, 2 niveaux max |
| Surcouches (modale, menu, toast) | `modality.md`, `alerts.md` : une seule à la fois, Annuler toujours présent |
| États (squelette, vide, erreur, badges) | `loading.md`, `feedback.md` : jamais d'écran blanc, prochaine étape |
| OSD lecteur | `buttons.md` + contraste sur vidéo : le lecteur reste sombre |

## Vérifications passées

- **Cibles** : audit DOM réel, 0 échec après exemptions prouvées (inputs dans un
  `<label>` de 44 px, liens étirés sur une carte de 414 px).
- **Contrastes** : recalculés dans le navigateur avec composition alpha, identiques au
  calcul hors navigateur — texte 9,52:1, accent 6,65:1, bordure de contrôle 3,09:1,
  libellé sur bouton primaire 6,52:1.
- **Console** : aucune erreur.
- **Thèmes** : clair et sombre relus séparément ; l'OSD reste sombre par conception.

## Ce qui reste à faire pour porter dans l'app

1. Ajouter les trois jetons à `src/lib/styles/tokens.css` (et aux 10 thèmes de
   `src/themes/`, où la bordure de contrôle doit être recalculée par palette).
2. Créer les primitives sous `src/lib/ui/controls/` (`Button`, `IconButton`, `Field`,
   `Switch`, `Segmented`, `Dialog`, `Toast`, `EmptyState`) au lieu des classes ad hoc.
3. Migrer les 110 fichiers qui portent un `<button>` vers `Button`/`IconButton`.
4. Remplacer les glyphes par le sprite (ou une icône SVG par usage).
5. Lancer `svelte-check`, les tests visuels et la matrice : la parité est un contrat,
   seule la finition change.

Les visuels d'affiche sont des SVG de remplissage : seule la géométrie compte ici.
