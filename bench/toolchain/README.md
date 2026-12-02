# Toolchain benchmark — Vite/Vitest vs Bun

Reproducible, Docker-only benchmark backing [ADR-0002](../../docs/adr/0002-toolchain-vite-vitest-vs-bun.md)
and [docs/bench/toolchain.md](../../docs/bench/toolchain.md). Nothing runs or installs on
the Mac: the host is `thomo@10.50.20.12`, Docker 27.5.0.

The same SvelteKit 3.4.1 / Svelte 5.59.2 SPA (filterable grid, 200 logic tests, 3 component
tests, 1 Playwright test) is run by two images:

| Variant | Image | Install | Tests |
|---|---|---|---|
| `node` | `node:24-bookworm` | `npm ci` | `vitest run` |
| `bun` | `oven/bun:1.4.5` | `bun install --frozen-lockfile` | `bun test` |

## Layout

```
package.json / bun.lock / package-lock.json   pinned deps and both lockfiles
src/                                          Svelte 5 app, grid, pure logic
test/logic/                                   200 table-driven tests
test/components/                              3 Testing Library tests
test/bun-preload.ts                           happy-dom + bun-plugin-svelte for bun test
e2e/, playwright.config.ts                    minimal Playwright parity probe
docker/Dockerfile.node|bun                    runtime + GNU time + Chromium
scripts/run-variant.sh                        one cold run, five timed stages
scripts/run-playwright.sh                     one Playwright run (npx vs bunx)
scripts/dev-ready.sh                          dev server until first HTTP 200
scripts/bench.sh                              orchestrator (sync via tar over ssh)
results/                                      committed raw logs of every run
```

## Commands

```sh
cd bench/toolchain
./scripts/bench.sh locks       # regenerate npm + bun lockfiles on the Docker host
./scripts/bench.sh run         # 3 cold runs per variant, logs in results/
./scripts/bench.sh playwright  # 3 Playwright runs per variant
./scripts/bench.sh clean       # remove containers, images, host work dir
```

`BENCH_HOST` and `BENCH_REMOTE` override the default host and `/home/thomo/sveltefin-bench`.

## Results at a glance (medians of 3)

| Stage | Node | Bun | Bun vs Node |
|---|---|---|---|
| install | 6.714 s | 0.831 s | −87.6 % |
| build | 6.034 s | 8.028 s | +33.0 % |
| logic tests | 1.447 s | 0.569 s | −60.7 % |
| component tests | 6.352 s | 0.908 s | −85.7 % |
| dev cold start | 3.496 s | 3.981 s | +13.9 % |
| total | 23.667 s | 14.036 s | −40.7 % |
| Playwright | 4.214 s | 3.786 s | −10.2 % |

Decision: Bun for install + tests, Node/Vite for build and dev, Vitest kept as a documented
fallback. Caveat: `bun test` on components needs `--conditions browser` and a preload that
registers `bun-plugin-svelte` 0.0.6 (details in the ADR).
