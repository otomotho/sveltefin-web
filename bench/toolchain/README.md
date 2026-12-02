# Toolchain benchmark — Vite/Vitest vs Bun

Reproducible, Docker-only benchmark backing [ADR-0002](../../docs/adr/0002-toolchain-vite-vitest-vs-bun.md)
and [docs/bench/toolchain.md](../../docs/bench/toolchain.md). Nothing runs or installs on
the Mac: the host is `thomo@10.50.20.12`, Docker 27.5.0.

The same SvelteKit 3.4.1 / Svelte 5.59.2 SPA (filterable grid, 200 logic tests, 3 component
tests, 2 MSW tests, 1 Playwright test) is run by two images:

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
test/msw/                                     2 MSW v2 interception tests
test/bun-preload.ts                           happy-dom + bun-plugin-svelte for bun test
e2e/, playwright.config.ts                    minimal Playwright parity probe
docker/Dockerfile.node|bun                    runtime + GNU time + Chromium
scripts/run-variant.sh                        one cold run, five timed stages
scripts/run-playwright.sh                     one Playwright run (npx vs bunx)
scripts/run-msw.sh                            one MSW probe (vitest vs bun test)
scripts/dev-ready.sh                          dev server until first HTTP 200
scripts/bench.sh                              orchestrator (sync via tar over ssh)
results/                                      committed raw logs of every run
```

## Commands

```sh
cd bench/toolchain
./scripts/bench.sh locks       # regenerate npm + bun lockfiles on the Docker host
./scripts/bench.sh run         # 3 cold runs per variant, logs in results/
./scripts/bench.sh msw         # 3 MSW runs per variant
./scripts/bench.sh playwright  # 3 Playwright runs per variant
./scripts/bench.sh clean       # remove containers, images, host work dir
```

`BENCH_HOST` and `BENCH_REMOTE` override the default host and `/home/thomo/sveltefin-bench`.

## Results at a glance (medians of 3)

| Stage | Node | Bun | Bun vs Node |
|---|---|---|---|
| install | 7.950 s | 0.911 s | −88.5 % |
| build | 6.214 s | 8.310 s | +33.7 % |
| logic tests | 1.411 s | 0.531 s | −62.4 % |
| component tests | 6.681 s | 0.799 s | −88.0 % |
| MSW tests | 7.367 s | 1.160 s | −84.3 % |
| dev cold start | 3.684 s | 3.748 s | +1.7 % |
| total | 26.723 s | 14.626 s | −45.3 % |
| Playwright | 3.723 s | 5.165 s | +38.7 % |

Decision: Bun for install + the single test runner, Node/Vite for build and dev. MSW v2
intercepts under Bun (2/2 tests), so no dual-runner fallback is carried by the product.
Caveat: `bun test` on components needs `--conditions browser` and a preload that registers
`bun-plugin-svelte` 0.0.6 (details in the ADR).
