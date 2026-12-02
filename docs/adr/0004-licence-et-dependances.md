# ADR-0004 — Licence GPL-2.0-or-later et dépendances Jellyfin

- **Statut** : accepté
- **Date** : 2026-12-02

## Décision

- Le projet est sous **GPL-2.0-or-later**, comme `jellyfin-web` (GPL-2.0).
- On **réutilise** les dépendances officielles plutôt que de les réécrire :
  - `@jellyfin/sdk` (client typé généré depuis l'OpenAPI du serveur) ;
  - `@jellyfin/ux-web` (icônes, polices, favicons) ;
  - `@jellyfin/libass-wasm` (rendu ASS/libass pour les sous-titres) ;
  - les 109 fichiers de traduction (Weblate, GPL) sont repris tels quels, avec la même
    clé de chaîne que la référence pour que les contributions restent compatibles.
- Les composants et le routage sont écrits **from scratch** en Svelte 5 : aucun copier-coller
  de JSX/JS de `jellyfin-web`. La référence sert de spécification de comportement, pas de
  source de code.

## Conséquences

- Compatible avec une redistribution dans une image conteneur.
- Un fichier `NOTICE` liste les projets et leurs licences.
- Toute nouvelle dépendance doit être compatible GPL-2.0 et justifiée en revue (pas de
  lib de composants complète, pas de framework CSS).
