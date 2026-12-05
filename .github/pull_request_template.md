Closes #

## Quoi

<!-- Ce que fait la PR, en 3 lignes maximum. -->

## Pourquoi

<!-- Le comportement de la référence visé, chemin cité (jellyfin-web au commit épinglé de `version.json`). -->

## Comment c'est vérifié

- [ ] Test rouge d'abord (commit `test: red — …`)
- [ ] `npm run check` + `npm run lint` + `npm test` + `npm run build`
- [ ] Scénario Playwright dual-run (trace API + diff de captures joints)
- [ ] Critères d'acceptation de l'issue tous cochés

## Captures (obligatoire si la PR touche un écran)

| Vue | Fichier |
|---|---|
| Mobile 390×844 | |
| Desktop 1440×900 | |
| TV 1920×1080 | |
| États (chargement / vide / erreur / focus) | |

- [ ] Captures ouvertes et relues avant demande de revue (défauts visibles corrigés)
- [ ] `html-validate` : 0 erreur sur le DOM rendu
- [ ] Aucune erreur console, aucun débordement, aucun texte tronqué
- [ ] Conforme à `docs/DESIGN.md` (grille, typo, focus, contrastes)

## Preuves

<!-- Liens/chemins vers les artefacts : trace API, captures, rapport de parité. -->

## Hors périmètre / dettes

<!-- Rien ou explicite, avec l'issue de suivi. -->
