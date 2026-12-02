# Plan d'action — sveltefin-web

> Objet : réimplémenter `jellyfin-web` à parité fonctionnelle 1:1 en SvelteKit 3 + Svelte 5,
> en remplacement drop-in du dossier `/web` d'un conteneur Jellyfin / Ferrofin, en TDD,
> avec toutes les actions (build, tests, QA Playwright) exécutées dans Docker.

## 0. Constat mesuré sur la référence

Mesures faites le 2026-12-02 sur `jellyfin/jellyfin-web@6d967b1` (clone superficiel) :

| Mesure | Valeur |
|---|---|
| Fichiers dans `src/` | 1 232 |
| Lignes | ~147 000 (70,5k JS · 28,3k TSX · 20,5k TS · 19k SCSS · 4,5k HTML) |
| Apps | 4 — `modern`, `legacy`, `dashboard`, `wizard` |
| Écrans / routes | **65** (5 publics, 11 modern, 8 legacy user, 5 pages user, 1 lecteur vidéo, 6 wizard, 28 dashboard async, 2 dashboard legacy, 1 éditeur de métadonnées, 1 page de config plugin) |
| Composants | 104 dossiers |
| Plugins client | 14 (lecteurs HTML video/audio/photo/pdf/comics/book/youtube, chromecast, session, SyncPlay, screensavers, still-watching, play-access) |
| Localisations | 109 fichiers de chaînes (Weblate) |
| Thèmes | 10 |
| **Méthodes API appelées** | **108** distinctes (sur les 412 opérations du serveur) |
| Tests existants | 19 fichiers — le filet est à écrire intégralement |

Deux faits structurants :

1. La référence est déjà une **SPA React** avec `createHashRouter`, montée sous `/web`, et
   `apps/modern` migre progressivement depuis `apps/legacy`. « 1:1 » = couvrir les deux,
   plus `dashboard` et `wizard`.
2. Le **contrat fini et mesurable**, c'est les 108 méthodes API et les 65 routes — pas une
   impression de « ça ressemble ». C'est notre équivalent du `412/412` de Ferrofin.

## 1. Architecture cible

Cinq couches, chacune testable indépendamment :

```
routes/            hash router (#/…, #!/…, *.html) — table de routes générée depuis la référence
  screens/         65 écrans, un dossier par route, testés par comportement
  features/        domaines (bibliothèques, lecture, utilisateur, admin, syncplay)
  ui/              composants Svelte 5 (runes), design tokens, thèmes
lib/api/           @jellyfin/sdk + enveloppes typées (108 méthodes, traces comparables)
lib/playback/      négociation PlaybackInfo, hls.js, lecteurs, sous-titres, reporting
lib/state/         stores (runes), cache, parité des clés localStorage
```

Contraintes non négociables du drop-in :

- **Hash routing uniquement** (`#/movie/…`, `#/home.html`, `#!/…` bang redirects) : les
  favoris, liens existants et pages de plugins serveur doivent continuer à fonctionner.
- Build **statique** (`adapter-static`, `ssr = false`), `index.html` unique, chemins
  relatifs, `config.json` lu à l'exécution (comme la référence).
- Aucun SSR, aucune fonction serveur : le conteneur Jellyfin se contente de servir des
  fichiers.
- Aucun secret côté client ; authentification = en-têtes `Authorization` gérés par le SDK.
- Les pages de configuration des **plugins serveur** restent en iframe (`/web/configurationpage`)
  — on ne réimplémente pas leur HTML.

## 2. Méthode : TDD et portes de sortie

Chaque issue suit le même cycle, sans exception :

1. **Rouge** — écrire le test d'abord (Vitest/RTL pour l'unité, Playwright pour le
   comportement), vérifier qu'il échoue pour la bonne raison.
2. **Vert** — implémentation minimale.
3. **Refactor** — extraction, typage strict, budget de taille.
4. **Parité** — le scénario Playwright est joué deux fois : référence (`jellyfin-web`)
   puis notre build, contre le **même serveur Jellyfin jetable**. On compare les traces
   d'appels API, l'état DOM utile et les captures.
5. **Revue** — le LLM relit le diff contre les critères d'acceptation, exécute les portes,
   puis merge.

Portes automatiques (CI, dans Docker) :

| Porte | Contenu | Bloquante |
|---|---|---|
| `typecheck` | `svelte-check` + `tsc --noEmit` strict | oui |
| `unit` | Vitest + Testing Library + MSW, couverture des modules touchés ≥ 90 % | oui |
| `build` | `vite build` statique + budget de bundle (gzip) | oui |
| `parity-smoke` | 3 scénarios dual-run (login, home, lecture) | oui sur PR UI |
| `visual` | captures 390/1440/1920 + états, `html-validate` sur le DOM rendu, relecture à l'œil (`docs/DESIGN.md`) | oui sur PR d'écran |
| `parity-full` | matrice complète 65 routes / 108 méthodes | nocturne + avant release |
| `dropin` | build copié dans `jellyfin/jellyfin` et `mangoleaf/ferrofin`, `/web` répond, login OK | oui sur release |

## 3. Milestones

| # | Milestone | Contenu | Porte de sortie |
|---|---|---|---|
| M0 | Fondations & harnais | repo, bench outillage, scaffold SPA, hash router, contrat drop-in, inventaire de parité, harnais Docker/Playwright, CI | le harnais dual-run produit un diff sur login + home, et le build boote dans le conteneur Jellyfin |
| M1 | Socle client | API, découverte serveur, auth/session, shell, thèmes, i18n, états d'erreur, préférences | login réel + restauration de session, 10 thèmes, 109 locales, zéro erreur console |
| M2 | Navigation & bibliothèques | home, films, séries, musique, livres, box sets, playlists, recherche, détails, filtres | chaque type de bibliothèque navigable, traces API identiques à la référence |
| M3 | Lecture | négociation, HLS/direct, sous-titres (dont ASS), pistes, reprise, OSD, queue, Live TV, cast, SyncPlay | 4K HEVC + transcode + ASS + reprise vérifiés sur serveur réel |
| M4 | Fonctions utilisateur | favoris, notes, vu, playlists, profil, préférences, queue, lyrics, now-playing | parité des actions utilisateur et de leurs effets serveur |
| M5 | Setup & onboarding | select/add server, login, mot de passe oublié, quick connect, wizard 6 étapes | serveur vierge → wizard complet → login |
| M6 | Dashboard admin | 28 écrans + 2 legacy + éditeur de métadonnées + config plugins | CRUD admin à parité sur serveur jetable |
| M7 | Legacy & TV | adaptateur legacy, layout TV/navigation spatiale, accessibilité, vieux navigateurs, budgets perf | audit a11y + TV + budget respectés |
| M8 | Gate 1:1 | couverture 108/108 API, 65/65 routes, drop-in dans les 2 images, matrice devices, release | gate vert, image publiée, `PARITY.md` à 100 % |

Ordre de dépendance : M0 → M1 → (M2 ∥ M5) → M3 → M4 → M6 → M7 → M8.
M2 et M5 peuvent avancer en parallèle après M1 ; M6 après M1 (indépendant de M2/M3) ;
M3 est le chemin critique.

## 4. Flux de travail demandé

```
feature → issue (1 milestone, 1 PR) → sous-agent (branche + tests + impl) → PR
        → review LLM (critères + portes + diff) → squash merge → mise à jour PARITY.md
```

Règles :

- **1 issue = 1 PR**, branche `feat/<issue#>-<slug>`, corps `Closes #<n>`, jamais de PR
  fourre-tout.
- **1 PR = 1 sous-agent = 1 worktree** : `scripts/wt-new.sh <issue> <slug>` crée une copie
  isolée hors du repo (`../sveltefin-web.wt/…`). Aucun agent ne code dans le checkout
  principal, `main` est en lecture seule pour eux. `scripts/wt-rm.sh <issue>` nettoie après
  merge.
- **Développement en local** dans le worktree (dev server, tests unitaires, typecheck,
  build). Docker ne sert qu'à la **porte QA** (Jellyfin jetable + Playwright), exécutée
  hors du poste sur `docker-hosts` et rapportée dans la PR : ce n'est pas une boucle de dev.
- **1 PR = 1 sous-agent** avec un brief fermé (voir `docs/agents/WORKFLOW.md`) : tests
  d'abord, périmètre de l'issue uniquement, portes exécutées, preuve de parité jointe.
- **Merge = revue LLM** : relecture du diff contre les critères d'acceptation, exécution
  ou vérification des portes, commentaire de revue, puis squash merge. Pas de merge sur
  CI verte seule.
- Une issue bloquée > 30 min sans progrès : le sous-agent commente l'issue et s'arrête,
  il n'improvise pas hors périmètre.
- Toute décision d'architecture nouvelle passe par un ADR avant le code.

## 5. Première vague (ordre d'exécution)

1. `M0: benchmark toolchain — Vite/Vitest vs Bun 1.4.5` → ADR-0002.
2. `M0: scaffold SvelteKit 3.4.1 + Svelte 5 SPA`.
3. `M0: hash router + table de routes`.
4. `M0: contrat de build drop-in`.
5. `M0: générateur d'inventaire de parité`.
6. `M0: harnais Vitest/RTL/MSW`.
7. `M0: harnais Playwright dual-run + serveur jetable`.
8. `M0: CI + budgets`.
9. `M1: couche API typée`.
10. `M1: découverte serveur + auth`.

Les issues 2 à 8 sont parallélisables après la 1 (décision d'outillage).

## 6. Risques et parades

| Risque | Impact | Parade |
|---|---|---|
| Volume (65 écrans, 14 plugins) | dérive de plusieurs mois | jalons courts, gate par milestone, backlog exhaustif dès maintenant |
| La référence bouge | cible mouvante | cible figée par commit (`6d967b1`), bump explicite + ADR |
| `bun-plugin-svelte` dormant depuis 03/2025 | tests composants Svelte impossibles sous Bun | bench en issue 1 ; repli Vitest garanti |
| Particularités Safari/iOS (HLS, ASS, PiP) | parité de lecture | matrice devices en M7, tests Playwright WebKit |
| Plugins serveur en iframe | page blanche si CSP/route changent | test drop-in dédié, jamais de réécriture de `/configurationpage` |
| Ancien navigateur / TV | référence supporte des cibles basses | `es-check` + layout TV en M7, pas en fin de projet |
| CI payant sur repo privé | blocage (déjà vécu) | décision visibilité à trancher avant M0-08 |
| Sur-ingénierie | dette | tout code non couvert par une issue est supprimé en revue |

## 7. Hors périmètre

- Serveur Jellyfin/Ferrofin, base de données, scan de médias, transcodage : consommés via HTTP.
- Plugins **serveur** (leur code .NET et leurs pages HTML) : inchangés, en iframe.
- Applications natives (Swiftfin, Findroid) et clients TV natifs.
- Toute fonctionnalité absente de la référence : la parité est le plafond, pas le plancher.
