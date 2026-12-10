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
| Phase | **M8 — gate 1:1 terminé** (5/5) : les dix milestones sont clos |
| Reference | [`jellyfin/jellyfin-web`](https://github.com/jellyfin/jellyfin-web) release `v12.4` @ `0a580ce` (published 2026-10-26) |
| Reference size | 1 225 files, ~119k LOC of code in `src/`, 4 apps, 15 client plugins |
| Parity target | **116 API members** (109 methods + 7 properties), **68 routes** (65 screens + 3 auxiliaries), **15 client plugins**, 108 locales, 6 themes |
| Stack | SvelteKit 3.4.1 · Svelte 5 · TypeScript strict · Vite 8 · Bun 1.4.5 (install + tests) · Playwright |
| Delivery | Static SPA mounted at `/web`, hash routing, droppable into `jellyfin/jellyfin` or `mangoleaf/ferrofin` |
| Licence | GPL-2.0-or-later (compatible with `jellyfin-web`) |
| Release | `v12.4.0` — from a tag, gated, with `/web` archive, CycloneDX SBOM and `SHA256SUMS` ([install](docs/INSTALL.md)) |

### Milestones

| Milestone | Closed | Scope |
|---|---|---|
| M0 — Foundations & harness | **10/10** | dual-run Playwright, CI, drop-in in both images, visual gate |
| M1 — Client core | **9/9** | typed API, discovery, auth, shell, 10 themes, 109 locales, states, input, preferences |
| M2 — Browsing | **15/15** | home, details, grids, shows, music, search, playlists, clips, box sets, books |
| M3 — Playback | **12/12** | negotiation, direct play, HLS, subtitles, tracks, OSD, progress, cast, SyncPlay |
| M4 — User features | **7/7** | favorites/likes/played, playlist editing, profile, six preferences pages, queue, lyrics, now-playing bar |
| M5 — Setup | **4/4** | server select/add, login, quick connect (authorizer), six-step wizard |
| M6 — Admin dashboard | **17/17** | shell, home widgets, activity, users, libraries + editor, metadata, plugins, tasks, logs, networking, devices, keys, backups, branding, playback, Live TV |
| M7 — Legacy, TV, a11y, perf | **6/6** | legacy URLs (134 mappings, ADR), TV layout + spatial nav, client plugins (ADR), es2019 + es-check, axe 0 violation, perf/Lighthouse gates |
| M8 — 1:1 gate | **5/5** | API contract (96 scenarios), 68 routes dual-run report, drop-in proven in both images, 99 browser/layout combos, tagged release with SBOM |
| M9 — Pipeline velocity | **4/4** | Playwright container, mechanical visual rules, data-driven router, flake fix |

**Works today**: server discovery and login against a real Jellyfin, full browsing (libraries,
details, search, filters, list and folder views), books (EPUB/PDF/CBZ), video and music
playback (direct play, direct stream, HLS transcode, 4K HEVC verified, subtitles, tracks,
cast, SyncPlay), **Live TV** (guide, channels, recordings, schedules, series timers, and
programming a recording from the guide), the **user features** (favorites, likes, watched
state with optimistic rollback, playlist editing with drag and drop, profile and avatars, the
six preference pages, the queue, synchronized lyrics and the persistent now-playing bar),
**remote control** of another session (pause, seek, volume, message — and this client obeys
the commands it receives), and the **complete admin dashboard**: home widgets with live
sessions, activity log, users and their tabs, libraries and their editor, settings, the
metadata/image editor, plugins and repositories, scheduled tasks, server logs, networking,
devices, API keys, backups, branding, playback settings and Live TV administration.

**Also verified**: the TV layout with spatial navigation, the legacy URL table (134 mappings,
redirects for `.html`/`#!/`/`#/wizard*`, ADR for the assumed divergences), WCAG AA (axe: 0
violations on 17 screens, keyboard-only journey, 200 % zoom), `es2019` with `es-check` in CI,
and measured performance (Lighthouse 98/98/88 desktop, budgets in CI, and a head-to-head with
the reference: 772 ms vs 1 472 ms LCP, 1.3 MB vs 6.4 MB transferred).

### Measured parity

Every count below is regenerable; the gates that need a server run it against a disposable
Jellyfin 12.4 with the pinned release (`v12.4` = `0a580ce`):

| Gate | Measurement (2026-12-06) | Source |
|---|---|---|
| Routes | **55/68 pass**, 3 divergences, 10 not playable (87 route × state cases) | [`parity/routes-report.md`](parity/routes-report.md) |
| API contract | **91/116 exercised** against the server, **25/116 local** by design, **0/116 unexercised** (gate: 116/116 green) | [`parity/api-report.md`](parity/api-report.md) |
| API identity | **206/211 methods** call an endpoint the release calls; **5 justified extensions** (0 unjustified); **51 reference endpoints not yet called** (visible debt, not an exemption) | [`parity/api-identity.md`](parity/api-identity.md) |
| Drop-in | **30/30 journeys** on Jellyfin 12.4 and Ferrofin 1.5.3, 0 residue | [`parity/dropin-report.md`](parity/dropin-report.md) |

The five Live TV routes are played against a provisioned M3U tuner and XMLTV guide, and
all five pass. The three remaining route divergences are `/queue` (product divergence,
assumed) and the reference's own console errors on `/dashboard/users` and `/userprofile`;
they are listed and justified in [ADR-0015](docs/adr/0015-routes-gate-divergences.md).
Not playable: 4 public routes behind the reference's session guard, 5 sequential wizard
steps, and `/configurationpage` without a plugin configuration page.

## Plugins internes

Tout ajout **hors release** vit dans `src/lib/plugins/`, jamais dans le cœur : sans plugin,
le comportement reste strictement 1:1 avec `jellyfin-web@12.4`. Ce ne sont **pas** des
plugins tiers installables — la liste est statique, les composants sont importés au build,
et une configuration ne peut pas exécuter de code arbitraire.

Activation dans `static/config.json`, à côté de la clé `plugins` de la référence (ne pas la
confondre) :

```json
{
	"sveltefin": {
		"plugins": ["rating", "simkl"],
		"simkl": { "clientId": "<client_id>" }
	}
}
```

- `sveltefin.plugins` absent ou vide ⇒ aucun plugin, cœur 1:1.
- Un id inconnu est ignoré et signalé par le registre, sans casser le rendu.
- `rating` : note par étoiles 1–10 sur les films et séries
  ([ADR-0016](docs/adr/0016-note-par-etoiles-extension.md)). Désactiver = retirer l'id.
- `simkl` : relie chaque utilisateur à Simkl (device flow AUTH V2) et pousse ses notes
  après une écriture Jellyfin, sans jamais tirer l'historique
  ([ADR-0017](docs/adr/0017-push-simkl-des-notes.md)). `clientId` vide ⇒ plugin inerte
  (aucune requête, aucune UI) ; la session reste dans le `localStorage` de l'utilisateur.

## Documents

- [`docs/HANDOVER.md`](docs/HANDOVER.md) — **reprendre le projet** : état vérifié, architecture, portes, dettes, prochaines étapes.
- [`docs/HISTORY.md`](docs/HISTORY.md) — les décisions et leurs raisons, dans l'ordre chronologique.
- [`docs/INSTALL.md`](docs/INSTALL.md) — mounting the release archive in Jellyfin/Ferrofin, verification, rollback.
- [`docs/device-matrix.md`](docs/device-matrix.md) — Chromium/Firefox/WebKit × desktop/mobile/TV, statuses, engine quirks, known gaps.
- [`CHANGELOG.md`](CHANGELOG.md) — generated from merged PRs (conventional commits).
- [`PLAN.md`](PLAN.md) — the action plan: milestones, gates, definition of done, risks.
- [`docs/DESIGN.md`](docs/DESIGN.md) — the visual bar: syntax, grid, typography, states, screenshot gate.
- [`backlog/`](backlog/) — machine-readable backlog; one YAML file per milestone, synced to GitHub issues.
- [`docs/adr/`](docs/adr/) — architecture decisions (drop-in contract, toolchain, parity strategy, licensing).
- [`docs/agents/WORKFLOW.md`](docs/agents/WORKFLOW.md) — the issue → PR → subagent → review → merge loop.
- [`docs/COMPATIBILITY.md`](docs/COMPATIBILITY.md) — which version maps to which `jellyfin-web` reference and server, and the bump policy.

## Non-goals

- Reimplementing the Jellyfin **server** (Ferrofin does that; we consume its API).
- Reimplementing **server-side plugin** configuration pages: they are HTML served by the
  Jellyfin server and stay embedded exactly as they are today (iframe, #60).
- Loading **client-side plugin modules** or reproducing the reference's `pluginManager`:
  the 15 built-in plugins are reimplemented natively, and a `config.json` that asks for
  an unknown plugin is reported without breaking boot ([ADR-0013](docs/adr/0013-plugins-client.md)).
- A native/TV app. Browser only, including the TV layout the reference already ships.

## Limites connues

- **Non couverts par la matrice navigateurs** : iOS Safari réel, Android Chrome réel, cast
  matériel (Chromecast) et TV matérielle (Tizen/webOS/Android TV). La matrice Playwright
  couvre Chromium, Firefox et WebKit × desktop/mobile/TV, pas ces appareils.
- **PiP** : le bouton est vérifié dans l'OSD ; l'entrée/sortie réelle n'est exercée que sous
  Chromium. Firefox et WebKit headless ne l'exposent pas de façon fiable.
- **Sortie audio réelle** : les médias sont mutés dans les tests (runners sans périphérique
  audio) ; le décodage et la timeline sont prouvés, pas la carte son.
- **Codecs directs** : H.264/AAC (MP4 et HLS MPEG-TS) sont couverts ; HEVC/AV1 en lecture
  directe, PGS/ASS et Live TV sans durée ne le sont pas dans la matrice.
- Sur macOS headless, WebKit ne fait pas avancer un média audio-only, même muet : limite du
  harnais local, levée sur le runner Linux de la CI.

Le détail et les preuves sont dans [`docs/device-matrix.md`](docs/device-matrix.md).
