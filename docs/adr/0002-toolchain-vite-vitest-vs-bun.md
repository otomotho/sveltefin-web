# ADR-0002 — Outillage : Vite + Vitest vs Bun 1.4.5

- **Statut** : **accepté** — 2026-12-02, tranché par l'issue #1 (benchmark outillage)
- **Décision** : **Bun 1.4.5** comme gestionnaire de paquets et **unique lanceur de tests**
  du produit ; **Node 24 + Vite 8** pour le build et le dev server. Les configs Vitest ne
  vivent que dans `bench/toolchain/` comme bras de mesure, pas comme repli produit.
- **Preuves** : [`docs/bench/toolchain.md`](../bench/toolchain.md), logs bruts dans
  `bench/toolchain/results/`.

## Contexte

Demande explicite d'évaluer Vite/Vitest contre Bun (1.4.5, publié le 2026-11-19) avant de
figer la stack. Tout tourne dans Docker sur `docker-hosts` (10.50.20.12), jamais sur le
poste. L'issue a été révisée en cours de route : la cible est **SvelteKit 3.4.1** (latest
stable) et non 2.70.4. La revue de la PR #83 a ajouté un critère décisif : **MSW v2** doit
intercepter sous `bun test`, puisque l'issue #6 en fait le socle des tests d'écran/API.

## Ce qui est comparable (et ce qui ne l'est pas)

| Étage | Remplaçable par Bun ? | Verdict mesuré |
|---|---|---|
| Gestionnaire de paquets | **oui** — `bun install` vs `npm ci` | Bun, −88.5 % |
| Build SvelteKit | **non** — le pipeline Kit est Vite ; Bun peut seulement exécuter Vite | Node plus rapide (Bun +33.7 %) |
| Tests unitaires TS purs | **oui** — `bun test` vs `vitest run` | Bun, −62.4 % |
| Tests de composants `.svelte` | **oui, avec réserves** — `bun-plugin-svelte` 0.0.6 + `Bun.plugin` + `--conditions browser` | Bun, 3/3 passent, −88.0 % |
| Tests avec MSW v2 | **oui** — `msw@2.15.0` intercepte le `fetch` de Bun | Bun, 2/2 passent, −84.3 % |
| Tests E2E | **oui** — Playwright tourne sous Bun | 3/3 passent sous Bun |
| Dev server / HMR | non comparable (Kit impose Vite) | quasi égal (Bun +1.7 %) |

## Protocole

Même source (`bench/toolchain/`, Kit 3.4.1 + Svelte 5.59.2, une grille filtrable, 200 tests
de logique, 3 tests de composant, 2 tests MSW), deux images Docker, 3 exécutions à froid sur
conteneurs neufs, médiane :

1. `npm ci` (node:24-bookworm) vs `bun install --frozen-lockfile` (oven/bun:1.4.5)
2. `vite build` exécuté par Node vs par Bun
3. `vitest run` vs `bun test` (logique seule)
4. `vitest run` vs `bun test --conditions browser` (avec composants)
5. `vitest run` vs `bun test --conditions browser` (MSW, 2 tests)
6. démarrage à froid du dev server (temps jusqu'à première réponse HTTP 200)
7. RSS au pic et durée totale (les cinq étages du pipeline)

Mesure séparée : Playwright 1.65.2, `npx playwright test` vs `bunx playwright test`,
Chromium préinstallé, 3 exécutions par runtime.

## Résultats (médianes de 3 runs)

| Étage | Node 24 + Vite/Vitest | Bun 1.4.5 | Écart |
|---|---|---|---|
| installation | 7.950 s | 0.911 s | **−88.5 %** |
| build | 6.214 s | 8.310 s | +33.7 % |
| tests logique (200) | 1.411 s | 0.531 s | **−62.4 %** |
| tests composant (3) | 6.681 s | 0.799 s | **−88.0 %** |
| tests MSW (2) | 7.367 s | 1.160 s | **−84.3 %** |
| dev server à froid | 3.684 s | 3.748 s | +1.7 % |
| **total 5 étages** | **26.723 s** | **14.626 s** | **−45.3 %** |
| Playwright (1 test) | 3.723 s, 3/3 | 5.165 s, 3/3 | +38.7 % |

Tous les tests passent des deux côtés : 200/200 logique, 3/3 composant, 2/2 MSW,
1/1 Playwright. Détail des runs, RSS et intervalles : `docs/bench/toolchain.md`.

## Décision

La règle de l'issue est remplie : Bun gagne **plus de 30 % sur des étages utiles**
(installation −88.5 %, logique −62.4 %, composants −88.0 %, MSW −84.3 %, total −45.3 %)
**et ne casse pas les tests de composant** (3/3). Le point qui pouvait être éliminatoire —
l'interception réseau par MSW v2 — est **mesuré et passe sous Bun** (2/2 tests, 3/3 runs,
mock rendu et requête non déclarée rejetée sans réseau réel). Playwright tourne aussi sous
Bun (3/3, plus lent et plus variable, mais fiable), et le faux `node` de l'image Bun est un
lien vers Bun lui-même (`process.versions.bun === "1.4.5"`).

Conséquence : **Bun est l'unique outillage de tests du produit** ;

- `bun install --frozen-lockfile` + `bun.lock` ;
- `bun test --conditions browser` pour la logique, les composants et les tests MSW, avec
  `bun-plugin-svelte` chargé par `test/bun-preload.ts` et happy-dom ;
- `bunx playwright test` pour la parité ;
- **build et dev restent Node 24 + Vite 8** : Bun y est 33.7 % plus lent au build, et Kit
  impose de toute façon Vite. On ne remplace pas ce qui n'est ni remplaçable ni plus rapide.

Il n'y a **pas de second lanceur de tests** dans le produit : les configs
`vitest.*.config.ts` sont confinées à `bench/toolchain/` et n'existent que pour produire la
colonne de comparaison Node. L'ADR ne prévoit plus de « repli Vitest » à maintenir.

## Conséquence sur le critère d'intégration

Le critère « une seule config de transform pour dev/build/test » n'est **pas** satisfait au
sens strict : le build passe par Vite, les tests par le plugin Svelte de Bun. La revue a
demandé de remplacer « non respecté, accepté » par la conséquence mesurée, la voici :

- l'étage qui dépend de cette double transformation — les tests de composant — passe 3/3
  sous Bun, avec le même source et les mêmes assertions ;
- l'étage réseau qui fonde le harnais de l'issue #6 — MSW v2 — intercepte bien sous Bun :
  2/2 tests passent, le JSON Jellyfin mocké s'affiche, et une requête non déclarée échoue
  sans réseau réel ;
- le build réel reste validé de bout en bout par Playwright, qui charge la sortie de
  `vite build` (3/3 sous Bun).

La divergence de transform est donc couverte par des mesures, pas seulement assumée. Le
risque résiduel est la dormance de `bun-plugin-svelte` (dernière version 0.0.6, mars 2025) ;
il est surveillé par ces mêmes tests à chaque montée de version de Svelte/Kit. Si le plugin
casse, la parade sera de figer Svelte/Kit ou de rouvrir cet ADR — pas de maintenir deux
lanceurs en parallèle.

## Critères de décision (dans l'ordre)

1. **Fiabilité** — tests de composants et Playwright passent sous Bun : OK, avec la réserve
   du plugin dormant et du drapeau `--conditions browser`.
2. **Intégration** — une seule config de transform : non satisfait au sens strict, mais la
   conséquence est mesurée (composants 3/3, MSW 2/2, Playwright sur le build 3/3) et ne
   repose pas sur un second lanceur produit.
3. **Vitesse** — gain ≥ 30 % sur install/tests : largement atteint (jusqu'à −88.5 %).
4. **CI** — Bun install reproductible (`bun.lock`), Playwright et MSW sous Bun validés ;
   Node reste présent pour le build et la QA.
