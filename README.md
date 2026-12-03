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
| Phase | **M3 — Playback** (catalogue complet, lecture en cours de livraison) |
| Reference | [`jellyfin/jellyfin-web`](https://github.com/jellyfin/jellyfin-web) `master` @ `6d967b1` (2026-12-01) |
| Reference size | 1 232 files, ~147k LOC in `src/`, 4 apps, 15 client plugins |
| Parity target | **108 API members** (102 methods + 6 properties), **68 routes** (65 screens + 3 auxiliaries), **15 client plugins**, 109 locales, 10 themes |
| Stack | SvelteKit 3.4.1 · Svelte 5 · TypeScript strict · Vite 8 · Bun 1.4.5 (install + tests) · Playwright |
| Delivery | Static SPA mounted at `/web`, hash routing, droppable into `jellyfin/jellyfin` or `mangoleaf/ferrofin` |
| Licence | GPL-2.0-or-later (compatible with `jellyfin-web`) |

### Milestones

| Milestone | Closed | Scope |
|---|---|---|
| M0 — Foundations & harness | **10/10** | dual-run Playwright, CI, drop-in in both images, visual gate |
| M1 — Client core | **9/9** | typed API, discovery, auth, shell, 10 themes, 109 locales, states, input, preferences |
| M2 — Browsing | **14/14** | home, details, grids, shows, music, search, playlists, clips, box sets, books |
| M3 — Playback | **3/12** | negotiation, direct play, HLS; subtitles, tracks, progress, OSD… |
| M4 — User features | 0/7 | favorites, playlists editing, profile, preferences pages, queue, lyrics |
| M5 — Setup | **4/4** | server select/add, login, quick connect (authorizer), six-step wizard |
| M6 — Admin dashboard | 0/16 | users, libraries, metadata, plugins, tasks, logs, Live TV |
| M7 — Legacy, TV, a11y, perf | 0/6 | legacy routes, TV layout, accessibility, budgets |
| M8 — 1:1 gate | 0/5 | 108/108 API, 68/68 routes, device matrix, release |
| M9 — Pipeline velocity | **3/4** | Playwright container, mechanical visual rules, data-driven router |

**Works today**: server discovery and login against a real Jellyfin, full browsing (libraries,
details, search, filters, list and folder views), books (EPUB/PDF/CBZ), and video playback for
direct play, direct stream and HLS transcode (4K HEVC verified), with resume and progress
reporting.

**Not yet**: player controls (OSD, chapters, PiP), track switching, music playback, Live TV, cast,
SyncPlay, the admin dashboard, and the TV layout.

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
