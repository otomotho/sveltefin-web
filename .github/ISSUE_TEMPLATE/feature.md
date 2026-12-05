---
name: Feature / parity
about: Une unité de parité livrable en une PR
title: ''
labels: ''
assignees: ''
---

## Objectif

<!-- Comportement visible attendu, du point de vue utilisateur. -->

## Référence (jellyfin-web au commit épinglé de `version.json`)

<!-- Chemins exacts dans la référence + routes/URLs concernées. -->

## Contrat API

<!-- Méthodes des 107 utilisées, avec paramètres attendus. -->

## Critères d'acceptation (TDD)

- [ ] Test rouge écrit d'abord, échoue pour la bonne raison
- [ ] Comportement implémenté, test vert
- [ ] Parité vérifiée en double exécution Playwright (trace API + captures)
- [ ] Aucune erreur console, aucun `any`, budget de bundle respecté
- [ ] `PARITY.md` mis à jour

## Hors périmètre

<!-- Ce que cette issue ne fait pas, pour éviter l'élargissement. -->
