# ADR-0002 — Outillage : Vite + Vitest vs Bun 1.4.5

- **Statut** : **proposé** — tranché par l'issue M0 « benchmark toolchain »
- **Date** : 2026-12-02
- **Contexte** : demande explicite d'évaluer Vite/Vitest contre Bun (dernier = 1.4.5,
  publié le 2026-11-19) avant de figer la stack. Tout doit tourner dans Docker, sur
  `docker-hosts` (10.50.20.12), jamais sur le poste.

## Ce qui est comparable (et ce qui ne l'est pas)

| Étage | Remplaçable par Bun ? |
|---|---|
| Gestionnaire de paquets | **oui** — `bun install` vs `npm ci` |
| Build SvelteKit | **non** — le pipeline Kit est Vite ; Bun peut seulement exécuter Vite |
| Tests unitaires TS purs | **oui** — `bun test` vs `vitest run` |
| Tests de composants `.svelte` | **incertain** — `bun-plugin-svelte` 0.0.6 (mars 2025) + `Bun.plugin` |
| Tests E2E | **non** — Playwright est officiellement Node |
| Dev server / HMR | non comparable (Kit impose Vite) |

## Protocole de mesure

Même source (`SvelteKit 2.70.4`, Svelte 5.59.2, une grille + 200 tests de logique +
3 tests de composant), deux conteneurs, 3 exécutions, machine à froid :

1. `npm ci` (node:24-bookworm) vs `bun install --frozen-lockfile` (oven/bun:1.4.5)
2. `vite build` exécuté par Node vs par Bun
3. `vitest run` vs `bun test` (logique seule, puis avec composants)
4. démarrage à froid du dev server (temps jusqu'à première réponse HTTP)
5. RSS au pic, temps total, taux d'échec

## Critères de décision (dans l'ordre)

1. **Fiabilité** : les tests de composants doivent tourner sans plugin abandonné.
2. **Intégration** : une seule config de transform pour dev/build/test (Vite).
3. **Vitesse** : gain mesuré ≥ 30 % sur install ou tests pour justifier une exception.
4. **CI** : support officiel Playwright/Node, cache reproductible.

## Décision par défaut (si le bench est non concluant)

Vite 8 + Vitest 5 + npm (lockfile unique), Bun écarté sauf pour les scripts. Le bench peut
renverser cette décision, il ne peut pas l'imposer sans chiffres reproductibles.
