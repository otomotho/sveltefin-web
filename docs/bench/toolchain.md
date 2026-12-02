# Toolchain benchmark — Vite/Vitest (Node) vs Bun 1.4.5

- **Issue** : #1 (M0), measured 2026-12-02
- **Headline** : Bun is 45.3 % faster end-to-end, runs Playwright reliably and intercepts MSW
  v2 under `bun test`; it is adopted as package manager + **sole test runner**, while
  Vite/Node keeps build and dev server. Decision: [ADR-0002](../adr/0002-toolchain-vite-vitest-vs-bun.md).

## Environment

| | |
|---|---|
| Host | `thomo@10.50.20.12` (VM `docker-hosts`), 12 vCPU, x86_64, Ubuntu 6.8.0-147 |
| Docker | 27.5.0 |
| Node image | `node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f` (`node:24-bookworm`) → node v24.23.0, npm 11.21.3 |
| Bun image | `oven/bun@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18` (`oven/bun:1.4.5`) → bun 1.4.5 |
| Bench images | `sveltefin-bench-node:local` `sha256:26809075…`, `sveltefin-bench-bun:local` `sha256:ad52caa4…` |
| Playwright | `@playwright/test@1.65.2`, Chromium headless shell baked in both images |
| MSW | `msw@2.15.0` (v2 line, as required by issue #6) |

The “Bun” image also ships `/usr/local/bun-node-fallback-bin/node`, which is a **symlink to
Bun** (`process.versions.bun === "1.4.5"`, compatibility `v26.3.0`). Every `node`-shebang
binary launched there, including Playwright, therefore runs on Bun.

## Shared source

`bench/toolchain/` is a minimal static SvelteKit SPA, used identically by both variants:

- `src/routes/+page.svelte` and `src/lib/MediaGrid.svelte` — Svelte 5 runes
  (`$state`, `$derived`, `$props`), filterable/sortable grid;
- `src/lib/media.ts` — pure filter/sort logic;
- `test/logic/media.test.ts` — **200 table-driven cases** against an independent reference
  implementation;
- `test/components/MediaGrid.test.ts` — **3 component tests** (render, filter, sort) with
  Testing Library;
- `test/msw/MediaFetcher.test.ts` — **2 MSW tests**: a mocked Jellyfin JSON is rendered by
  `MediaFetcher.svelte`, and an undeclared request fails instead of reaching the network;
- Node side: `vitest run` + jsdom; Bun side: `bun test` + `happy-dom` + `bun-plugin-svelte`
  0.0.6 registered through `Bun.plugin()` in a preload file.

Pinned versions (all resolve identically on both sides):

| Package | Version |
|---|---|
| `@sveltejs/kit` | 3.4.1 |
| `svelte` | 5.59.2 |
| `@sveltejs/vite-plugin-svelte` | 7.3.2 |
| `@sveltejs/adapter-static` | 4.0.1 |
| `vite` | 8.4.1 |
| `vitest` | 5.1.2 |
| `typescript` | 6.0.3 |
| `@testing-library/svelte` | 5.4.2 |
| `msw` | 2.15.0 |
| `jsdom` | 31.0.1 |
| `happy-dom` | 21.0.4 |
| `bun-plugin-svelte` | 0.0.6 |

> The issue was opened with SvelteKit 2.70.4; the human revised it mid-run to **latest
> stable 3.4.1**. Kit 3 rejects `svelte.config.js` — see “Kit 3 migration” below. All
> numbers in this file are for Kit 3.4.1. `vitest` is retained in the bench only as the
> Node measurement arm; the product uses one test runner (Bun).

## Protocol

For each variant (`node`, `bun`) and each run (`1..3`):

1. Start a **fresh container** from the variant image, mount the bench as `/src:ro`, copy it
   to `/work`, delete any `node_modules`/build output.
2. `install` — `npm ci --no-audit --no-fund` vs `bun install --frozen-lockfile`.
3. `build` — `vite build` executed by Node vs by Bun.
4. `logic` — `vitest run --config vitest.logic.config.ts` vs `bun test test/logic`.
5. `components` — `vitest run --config vitest.components.config.ts` vs
   `bun test --conditions browser test/components`.
6. `dev` — `vite dev` cold start, measured until the first HTTP 200 from
   `http://127.0.0.1:5173/`; then the process group is killed.
7. `total` — sum of the five stages above.

Wall time comes from `date +%s%N` around each stage; peak RSS comes from GNU `time -f '%M'`
(the maximum resident set of the largest process in the stage, not the sum of workers).
Every run starts from an empty dependency tree inside a fresh container.

Two **separate** measurements run on the same sources, 3 runs per variant each:

- **MSW** (`bench.sh msw`): `vitest run --config vitest.msw.config.ts` vs
  `bun test --conditions browser test/msw`, in fresh containers, to decide whether Bun can
  carry the MSW-based API/screen harness required by issue #6.
- **Playwright** (`bench.sh playwright`): `npx playwright test` vs `bunx playwright test`
  from `/opt/pw`, against `build/` served by a tiny `node:http` static server (Node runtime
  vs Bun runtime). Chromium is baked into the images, so there is no browser download.

## Results — medians of 3 cold runs

| Stage | Node 24 + Vite/Vitest | Bun 1.4.5 | Bun vs Node |
|---|---|---|---|
| install | **7.950 s** (7.619–9.151) | **0.911 s** (0.907–1.019) | **−88.5 %** |
| build (`vite build`) | **6.214 s** (6.043–7.420) | **8.310 s** (7.842–9.050) | +33.7 % (slower) |
| logic tests (200) | **1.411 s** (1.370–1.518) | **0.531 s** (0.528–0.658) | **−62.4 %** |
| component tests (3) | **6.681 s** (6.327–6.748) | **0.799 s** (0.771–0.834) | **−88.0 %** |
| dev server cold start | **3.684 s** (3.336–3.772) | **3.748 s** (3.264–4.107) | +1.7 % (slower) |
| **total (5 stages)** | **26.723 s** (25.328–27.193) | **14.626 s** (13.344–15.309) | **−45.3 %** |

Peak RSS (MB), same runs:

| Stage | Node | Bun |
|---|---|---|
| install | 310.5 | 104.7 |
| build | 475.1 | 437.7 |
| logic tests | 137.5 | 91.4 |
| component tests | 474.4 | 107.5 |
| dev server | 554.3 | 574.5 |
| **observed peak** | **554.3** | **574.5** |

MSW v2 (separate, 3 runs, 2 tests each):

| Runtime | Result | Time | Δ |
|---|---|---|---|
| Node + `vitest run` | **3/3 runs, 2/2 tests passed** | **7.367 s** (6.847–9.859) | — |
| Bun + `bun test` | **3/3 runs, 2/2 tests passed** | **1.160 s** (1.025–1.409) | **−84.3 %** |

MSW **does intercept Bun's `fetch`**: the mocked `Items` payload renders and an undeclared
request is rejected (`onUnhandledRequest: 'error'`) instead of reaching the network. Bun is
therefore allowed to be the test runner; the Vitest configs stay in `bench/` as the
measurement arm only, not as a product fallback.

Playwright (separate, 3 runs, 1 test each):

| Runtime | Result | Time | Peak RSS |
|---|---|---|---|
| Node + `npx playwright` | **3/3 passed** | **3.723 s** (3.722–3.732) | 174.2 MB |
| Bun + `bunx playwright` | **3/3 passed** | **5.165 s** (3.957–6.382) | 151.3 MB |

Playwright works under Bun but is 38.7 % slower on the median and far more variable
(3.96–6.38 s vs 3.72–3.73 s under Node). It remains viable for the parity harness; the
variance is a CI concern, not a blocker.

## Test results

| Suite | Node/Vitest | Bun |
|---|---|---|
| logic | 200 passed / 0 failed | 200 passed / 0 failed |
| components | 3 passed / 0 failed | 3 passed / 0 failed (with `--conditions browser`) |
| MSW | 2 passed / 0 failed | 2 passed / 0 failed |
| Playwright | 1 passed / 0 failed | 1 passed / 0 failed |

## Failures and gotchas (all resolved, none hidden)

### Kit 3 migration

SvelteKit 3.4.1 no longer reads `svelte.config.js`. The first build/dev attempt failed with:

```
SvelteKit error: config_file_unsupported
`svelte.config.js` is no longer used. Please pass configuration via the `sveltekit(...)`
plugin in your Vite config.
https://svelte.dev/e/kit/config_file_unsupported
```

Fix: `svelte.config.js` was removed and the adapter moved into `vite.config.ts`:

```ts
sveltekit({ adapter: adapter({ fallback: 'index.html' }) })
```

The same code runs unchanged on Kit 3 for both variants.

### Bun component tests need the browser export condition

`bun test test/components` alone fails all 3 tests:

```
Svelte error: lifecycle_function_unavailable
`mount(...)` is not available on the server
https://svelte.dev/e/lifecycle_function_unavailable
  at lifecycle_function_unavailable (/work/node_modules/svelte/src/internal/server/errors.js:126:20)
  at mount (/work/node_modules/svelte/src/index-server.js:25:4)
```

Bun resolves the `svelte` package's default (server) export. Passing
`--conditions browser` selects `src/index-client.js`, and the 3 tests then pass. The final
command is `bun test --conditions browser test/components`.

### `bun-plugin-svelte` is a bundler plugin

0.0.6 documents only `Bun.build` and Bun's fullstack dev server. To use it under
`bun test`, `test/bun-preload.ts` registers it at runtime:

```ts
import { plugin } from 'bun';
import { SveltePlugin } from 'bun-plugin-svelte';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
plugin(SveltePlugin({ forceSide: 'client', development: true }));
```

This works but is outside the plugin's documented surface (last npm release 0.0.6,
2025-03). The MSW and Playwright measurements above are the guardrails: the test
transform path is exercised with real component + network interception, and the built
output is exercised end-to-end.

### macOS AppleDouble files

The first sync carried `._*` files into the container, which Vitest parsed as tests. The
sync now recreates the host work dir and the run script deletes `._*` before testing. Not a
benchmark result, just a harness fix worth knowing.

## Limits

- One host, no CPU pinning, no repetition across machines; medians of 3 only.
- “Cold” means a fresh container and empty `node_modules`, not a cold Docker layer cache or
  a cold page cache on the host.
- Peak RSS is `getrusage` max of the largest process; Vitest workers are not summed.
- Component tests compare different DOM implementations (jsdom vs happy-dom), so the 8×
  gap measures the whole harness, not just the runner.
- 200 logic tests, 3 component tests and 2 MSW tests are a harness probe, not the full
  future suite.
- Playwright measures a single trivial test; browser startup dominates, and Bun's timings
  have a wide spread.

## Reproduce

```sh
cd bench/toolchain
./scripts/bench.sh locks       # regenerate package-lock.json + bun.lock on the Docker host
./scripts/bench.sh run         # 3 cold runs per variant → results/*.txt
./scripts/bench.sh msw         # 3 MSW runs per variant
./scripts/bench.sh playwright  # 3 Playwright runs per variant
./scripts/bench.sh clean       # remove containers, images, host work dir
```

Raw logs for every run are committed in `bench/toolchain/results/`.
