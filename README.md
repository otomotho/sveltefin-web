# sveltefin-web

[![CI](https://github.com/otomotho/sveltefin-web/actions/workflows/ci.yml/badge.svg)](https://github.com/otomotho/sveltefin-web/actions/workflows/ci.yml)
[![Drop-in](https://github.com/otomotho/sveltefin-web/actions/workflows/dropin.yml/badge.svg)](https://github.com/otomotho/sveltefin-web/actions/workflows/dropin.yml)

**A drop-in replacement for `jellyfin-web`: same features, same hash routes, same HTTP API, built with SvelteKit 3 and Svelte 5.**

Goal: point a Jellyfin (or Ferrofin) container's `/web` at this build and get the same
client, screen for screen, with `1:1` parity measured against the reference — not
approximated. Everything is test-first, and every parity claim is backed by a dual-run
Playwright scenario against a real server.

> Parity is the product. Svelte is the implementation detail.

## Status

| | |
|---|---|
| Phase | **M0 — Fondations & harnais** (nothing usable yet) |
| Reference | [`jellyfin/jellyfin-web`](https://github.com/jellyfin/jellyfin-web) `master` @ `6d967b1` (2026-12-01) |
| Reference size | 1 232 files, ~147k LOC in `src/`, 4 apps, 14 client plugins |
| Parity target | **108 API members** (102 methods + 6 properties), **68 routes** (65 screens + 3 auxiliaries), **15 client plugins**, 109 locales, 10 themes |
| Stack | SvelteKit 3.4.1 · Svelte 5 · TypeScript strict · Vite 8 · Vitest 5 · Playwright |
| Delivery | Static SPA mounted at `/web`, hash routing, droppable into `jellyfin/jellyfin` or `mangoleaf/ferrofin` |
| Licence | GPL-2.0-or-later (compatible with `jellyfin-web`) |

## Documents

- [`PLAN.md`](PLAN.md) — the action plan: milestones, gates, definition of done, risks.
- [`docs/DESIGN.md`](docs/DESIGN.md) — the visual bar: syntax, grid, typography, states, screenshot gate.
- [`backlog/`](backlog/) — machine-readable backlog; one YAML file per milestone, synced to GitHub issues.
- [`docs/adr/`](docs/adr/) — architecture decisions (drop-in contract, toolchain, parity strategy, licensing).
- [`docs/agents/WORKFLOW.md`](docs/agents/WORKFLOW.md) — the issue → PR → subagent → review → merge loop.

## Non-goals

- Reimplementing the Jellyfin **server** (Ferrofin does that; we consume its API).
- Reimplementing **server-side plugin** configuration pages: they are HTML served by the
  Jellyfin server and stay embedded exactly as they are today.
- A native/TV app. Browser only, including the TV layout the reference already ships.
