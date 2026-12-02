# Critères visuels et syntaxiques

> La parité avec `jellyfin-web` fixe **quoi** afficher. Ce document fixe **à quel niveau
> de finition**. Un écran qui « ressemble » mais laisse un texte coupé, un décalage de 2 px
> ou un `button` dans un `button` est refusé.

## 1. Deux exigences distinctes

1. **Parité** — mêmes informations, même hiérarchie, mêmes actions, mêmes états que la
   référence, aux mêmes endroits. Comparaison par double exécution (ADR-0003).
2. **Qualité** — le rendu doit être propre même là où la référence est approximative :
   alignements, rythme vertical, gestion des débordements, états de focus.

La parité ne justifie jamais un défaut de rendu : on reproduit la structure, pas les bugs.

## 2. Syntaxe et structure (non négociable)

- HTML valide : pas de `button`/`a` imbriqués, pas de `div` dans `p`, pas d'`id` dupliqué,
  pas de `label` orphelin. Vérifié sur le DOM **rendu**, pas seulement sur le source.
- `svelte-check` à 0 erreur, 0 warning ; aucun `{@html}` non justifié.
- Rôles ARIA cohérents avec l'élément réel (pas de `role="button"` sur un `<button>`).
- Aucune erreur ni warning console sur les écrans livrés.
- Aucun débordement horizontal, aucun texte tronqué sans ellipse explicite, aucune image
  déformée (ratio respecté).

## 3. Grille et espacement

- Base **4 px** : échelle 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64. Pas de valeur arbitraire.
- Gouttières de grille constantes par breakpoint ; cartes alignées sur la même colonne.
- Padding de page : 16 px mobile, 24 px tablette, 32 px desktop ; safe-area iOS respectée.
- Hauteur des contrôles ≥ 44 px (tactile) et ≥ 56 px en layout TV.

## 4. Typographie

- Échelle : 12 / 14 / 16 / 20 / 24 / 32 / 40. Interlignage 1.4 (texte), 1.2 (titres).
- Largeur de lecture ≤ 75 caractères ; pas de titre sur 3 lignes en mobile.
- Chiffres tabulaires pour durées, compteurs et progression (pas de tremblement).
- Une seule famille d'interface ; les titres de médias peuvent utiliser la police fournie
  par le branding serveur, avec fallback immédiat si absente.

## 5. Couleurs et thèmes

- **Tokens uniquement** : aucune couleur en dur dans un composant.
- Contraste AA minimum sur texte et contrôles, vérifié sur les 10 thèmes.
- Les états hover / focus / active / disabled / selected sont définis pour chaque composant
  interactif ; le focus est visible au clavier, jamais supprimé.
- Les images de fond (backdrop) ont un voile garantissant la lisibilité du texte par-dessus.

## 6. États

Chaque écran définit explicitement : chargement, vide, erreur, hors ligne, et (si pertinent)
non autorisé. Le squelette de chargement reprend la géométrie du contenu final : **aucun
layout shift** à l'arrivée des données.

## 7. Mouvement

- Transitions 120–200 ms, easing standard ; rien de décoratif gratuit.
- `prefers-reduced-motion` supprime les translations et les fondus non essentiels.
- Aucune animation ne bloque une action (pas de file d'attente d'animations).

## 8. Images

- `srcset` et dimensions réservées (`width`/`height` ou ratio) pour éviter le reflow.
- Pas d'agrandissement au-delà de la résolution source ; placeholder avant chargement.
- Pictogrammes et logos : `@jellyfin/ux-web`, jamais redessinés approximativement.

## 9. Porte visuelle (chaque PR d'écran)

Une PR d'écran fournit un **jeu de captures** rendu par Playwright :

| Capture | Taille |
|---|---|
| Mobile | 390 × 844 |
| Desktop | 1440 × 900 |
| TV | 1920 × 1080 |
| États clés | chargement, vide, erreur, focus clavier |

Puis le relecteur (le LLM) **ouvre les images** et juge :

1. structure et hiérarchie comparables à la référence ;
2. alignements et rythme vertical (pas de décalage visible) ;
3. textes non coupés, pas de chevauchement, pas de scroll horizontal ;
4. contraste et lisibilité, focus visible ;
5. cohérence entre les quatre captures (mêmes espacements, mêmes tailles relatives).

Une PR sans captures, ou avec une capture qui trahit un défaut, est refusée — même si les
tests passent. Les captures sont attachées à la PR et archivées avec le rapport de parité.
