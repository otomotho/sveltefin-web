# ADR-0002 — Outillage : Vite + Vitest vs Bun 1.4.5

- **Statut** : **accepté** — 2026-12-02, tranché par l'issue #1 (benchmark outillage)
- **Décision** : **Bun 1.4.5** comme gestionnaire de paquets et lanceur de tests unitaires ;
  **Node 24 + Vite 8** conservés pour le build et le dev server ; Vitest conservé en repli.
- **Preuves** : [`docs/bench/toolchain.md`](../bench/toolchain.md), logs bruts dans
  `bench/toolchain/results/`.

## Contexte

Demande explicite d'évaluer Vite/Vitest contre Bun (1.4.5, publié le 2026-11-19) avant de
figer la stack. Tout tourne dans Docker sur `docker-hosts` (10.50.20.12), jamais sur le
poste. L'issue a été révisée en cours de route : la cible est **SvelteKit 3.4.1** (latest
stable) et non 2.70.4.

## Ce qui est comparable (et ce qui ne l'est pas)

| Étage | Remplaçable par Bun ? | Verdict mesuré |
|---|---|---|
| Gestionnaire de paquets | **oui** — `bun install` vs `npm ci` | Bun, −87.6 % |
| Build SvelteKit | **non** — le pipeline Kit est Vite ; Bun peut seulement exécuter Vite | Node plus rapide (Bun +33 %) |
| Tests unitaires TS purs | **oui** — `bun test` vs `vitest run` | Bun, −60.7 % |
| Tests de composants `.svelte` | **oui, avec réserves** — `bun-plugin-svelte` 0.0.6 + `Bun.plugin` + `--conditions browser` | Bun, 3/3 passent, −85.7 % |
| Tests E2E | **oui** — Playwright tourne sous Bun | 3/3 passent sous Bun |
| Dev server / HMR | non comparable (Kit impose Vite) | Node plus rapide (Bun +13.9 %) |

## Protocole

Même source (`bench/toolchain/`, Kit 3.4.1 + Svelte 5.59.2, une grille filtrable, 200 tests
de logique, 3 tests de composant), deux images Docker, 3 exécutions à froid sur conteneurs
neufs, médiane :

1. `npm ci` (node:24-bookworm) vs `bun install --frozen-lockfile` (oven/bun:1.4.5)
2. `vite build` exécuté par Node vs par Bun
3. `vitest run` vs `bun test` (logique seule)
4. `vitest run` vs `bun test --conditions browser` (avec composants)
5. démarrage à froid du dev server (temps jusqu'à première réponse HTTP 200)
6. RSS au pic et durée totale

Mesure séparée : Playwright 1.65.2, `npx playwright test` vs `bunx playwright test`,
Chromium préinstallé, 3 exécutions par runtime.

## Résultats (médianes de 3 runs)

| Étage | Node 24 + Vite/Vitest | Bun 1.4.5 | Écart |
|---|---|---|---|
| installation | 6.714 s | 0.831 s | **−87.6 %** |
| build | 6.034 s | 8.028 s | +33.0 % |
| tests logique (200) | 1.447 s | 0.569 s | **−60.7 %** |
| tests composant (3) | 6.352 s | 0.908 s | **−85.7 %** |
| dev server à froid | 3.496 s | 3.981 s | +13.9 % |
| **total 5 étages** | **23.667 s** | **14.036 s** | **−40.7 %** |
| Playwright (1 test) | 4.214 s, 3/3 | 3.786 s, 3/3 | −10.2 % |

Tous les tests passent des deux côtés : 200/200 logique, 3/3 composant, 1/1 Playwright.
Détail des runs, RSS et intervalles : `docs/bench/toolchain.md`.

## Décision

La règle de l'issue est remplie : Bun gagne **plus de 30 % sur des étages utiles**
(installation −87.6 %, logique −60.7 %, composants −85.7 %, total −40.7 %) **et ne casse pas
les tests de composant** (3/3). Le harnais de parité n'est pas un obstacle : Playwright
tourne sous Bun (3/3, et le faux `node` de l'image Bun est un lien vers Bun lui-même —
`process.versions.bun === "1.4.5"`).

Conséquence : **Bun devient le gestionnaire de paquets et le lanceur de tests** ;

- `bun install --frozen-lockfile` + `bun.lock` (le `package-lock.json` reste généré pour le
  repli et la CI Node) ;
- `bun test` pour la logique, `bun test --conditions browser` pour les composants, avec
  `bun-plugin-svelte` chargé par `test/bun-preload.ts` et happy-dom ;
- `bunx playwright test` pour la parité ;
- **build et dev restent Node 24 + Vite 8** : Bun y est 33 % et 14 % plus lent, et Kit impose
  de toute façon Vite. On ne remplace pas ce qui n'est ni remplaçable ni plus rapide.

## Réserves et repli

1. `bun-plugin-svelte` 0.0.6 date de mars 2025 et ne documente pas `bun test` : le montage
   repose sur `Bun.plugin()` (runtime) et sur `--conditions browser`. Sans ce drapeau,
   `bun test` échoue avec `lifecycle_function_unavailable: mount(...) is not available on
   the server` (voir le bench). C'est le point fragile de la décision.
2. Deux pipelines de transformation coexistent (Vite pour build/dev, le plugin Bun pour les
   tests). La source est unique, mais un composant pourrait théoriquement passer sous Bun et
   casser au build ; le test Playwright sur le build réel attrape ce cas.
3. **Repli documenté** : les configs `vitest.logic.config.ts` /
   `vitest.components.config.ts` restent dans le dépôt. Si une montée de version de
   Svelte/Kit casse le plugin Bun, on repasse les étages `logic`/`components` sur
   `vitest run` sans toucher aux tests. Le repli est un changement de commande, pas une
   réécriture.
4. CI : Playwright reste officiellement supporté sous Node ; Bun ne remplace pas Node dans
   l'image de QA. Les deux runtimes coexistent.

## Critères de décision (dans l'ordre)

1. **Fiabilité** — tests de composants et Playwright passent sous Bun : OK, avec la réserve
   du plugin dormant et du drapeau `--conditions browser`.
2. **Intégration** — une seule config de transform (Vite) : non respecté pour les tests ;
   accepté au vu des gains et du repli Vitest.
3. **Vitesse** — gain ≥ 30 % sur install/tests : largement atteint.
4. **CI** — Bun install reproductible (`bun.lock`), Playwright sous Bun validé ; Node reste
   présent pour la QA et le build.
