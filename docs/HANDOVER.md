# Reprendre le projet — état, architecture, portes, suite

> Écrit le 2026-12-09 sur `main` = `626166f`. **Le repo dérive :** relire `git log` et
> relancer les portes avant de croire un chiffre de ce document. Les chiffres cités sont
> ceux des artefacts committés à cette date.
>
> Compagnons : [`HISTORY.md`](HISTORY.md) (récit daté), [`agents/WORKFLOW.md`](agents/WORKFLOW.md)
> (processus issue → PR), [`COMPATIBILITY.md`](COMPATIBILITY.md) (politique de pin),
> [`../PARITY.md`](../PARITY.md) (inventaire) et les ADR de [`adr/`](adr/).

## 1. Le projet en dix lignes

`sveltefin-web` est une **réimplémentation complète de `jellyfin-web` en SvelteKit 3.4.1 +
Svelte 5 + TypeScript strict**, livrée comme un **drop-in `/web`** : on remplace le dossier
`/web` d'une image `jellyfin/jellyfin` ou `mangoleaf/ferrofin`, et l'interface est la nôtre.

La cible de parité n'est pas `master` mais **une release publiée** : aujourd'hui `v12.4`
(commit `0a580ce`, publiée le 2026-10-26), et notre version suit la release (`12.4.0`).
Tout écart est soit **mesuré et justifié** (ADR, `parity/`), soit **un bug**.

Deux principes structurent le code :

1. **le cœur est 1:1 avec la release** — il ne contient aucun ajout produit ;
2. **tout ajout hors release vit dans `src/lib/plugins/`**, activé par `config.json`
   (`sveltefin.plugins`). Sans plugin actif, le comportement est celui de la release.

Dépôt public : `github.com/otomotho/sveltefin-web` (GPL-2.0-or-later). `main` est
**protégée** : aucune poussée directe, PR obligatoire, 5 checks requis, `enforce_admins`.

## 2. Démarrer en dix minutes

```sh
git clone git@github.com:otomotho/sveltefin-web.git
cd sveltefin-web
bun install
bun run check        # svelte-check + eslint (le vrai check, pas un grep)
bun run test         # 2400+ tests unitaires — ATTENTION : bun run test, jamais `bun test`
bun run build        # build statique + budget gzip
```

Pour travailler sur une issue (jamais dans le checkout principal) :

```sh
scripts/wt-new.sh <issue> <slug>    # worktree + branche feat/<issue>-<slug>
scripts/issue-start.sh <issue> <slug>  # label status/in-progress + commentaire
```

Après merge : `scripts/wt-rm.sh <issue>`.

Les scripts de parité ont besoin d'un clone de référence local :

```sh
git clone https://github.com/jellyfin/jellyfin-web.git .cache/jellyfin-web
node scripts/parity-inventory.mjs   # place le clone sur le pin et régénère les inventaires
```

## 3. Architecture, fichier par fichier

| Chemin               | Rôle                                                                                                                                                 | Règle                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/lib/router/`    | routeur hash `#/…`, `routes.manifest.json` (68 routes)                                                                                               | généré par `scripts/generate-routes.mjs` ; **ne pas ajouter de route** sans la référence |
| `src/lib/api/`       | client typé : `client.ts` (façade) + `domains/*` (20 domaines)                                                                                       | **jamais** de méthode dans `client.ts`, toujours dans un domaine, même pipeline `run()`  |
| `src/lib/i18n/`      | 108 locales générées depuis la référence + `app-strings.json` pour nos clés `App.*`                                                                  | toute chaîne maison va dans `app-strings.json` (fr + en-us)                              |
| `src/lib/plugins/`   | plugins internes : `registry.ts` (pur), `index.ts` (liste statique), `runtime.svelte.ts` (`$state.raw`), `events.ts` (bus typé), `rating/`, `simkl/` | activation par `config.json` → `sveltefin.plugins` ; **absent = cœur 1:1**               |
| `static/config.json` | config runtime (thèmes, serveurs, `sveltefin.*`)                                                                                                     | la clé `plugins` d'origine est celle de la référence : ne pas la confondre               |
| `parity/`            | artefacts générés et **committés** (routes, api, identité, drop-in, dérive)                                                                          | jamais édités à la main ; `--check` en CI                                                |
| `qa/`                | harnais réels : dual-run, contrat API, drop-in, visuel, perf                                                                                         | Docker **uniquement** sur `thomo@10.50.20.12`                                            |
| `scripts/`           | générateurs, portes, veille releases/dérive                                                                                                          | chacun a son `--check` et, souvent, son `*.test.mjs`                                     |

### Les plugins internes (décision du 2026-12-07)

Ce ne sont **pas** des plugins tiers installables : la liste est statique, les composants
sont importés au build, et `config.json` choisit seulement **quels plugins embarqués sont
actifs**. Une config ne peut donc pas exécuter de code arbitraire.

```json
{ "sveltefin": { "plugins": ["rating"] } }
```

- clé absente ou vide → **aucun plugin**, comportement strictement celui de la release ;
- id inconnu → ignoré et signalé par le registre, jamais une exception ;
- slots disponibles : `details-actions` (rangée d'actions d'un item) et `preferences-section`
  (bloc « Connexions » des préférences utilisateur).

Plugins livrés : `rating` (note 1–10). En cours : `simkl` (voir §7).
Contrat et mode d'emploi : `src/lib/plugins/types.ts` et ADR-0016.

## 4. Les portes, ce qu'elles prouvent

Huit jobs sur chaque PR (`ci.yml`). Toutes doivent être vertes **avant** merge, sans
exception : un merge avec un check rouge est arrivé deux fois et a coûté une CI rouge sur
`main`.

| Porte     | Ce qu'elle prouve                                                                                         | Durée typique |
| --------- | --------------------------------------------------------------------------------------------------------- | ------------- |
| `check`   | svelte-check (0 erreur) + eslint                                                                          | ~1 min        |
| `test`    | unitaires bun (2400+) **et** `node --test scripts/*.test.mjs`                                             | ~1 min        |
| `build`   | build statique + budget gzip (JS 165 149/177 264 o, CSS 5 162/5 781 o)                                    | ~30 s         |
| `parity`  | inventaire, fraîcheur des 12 artefacts, contrat API, **identité d'API**, routes, matrice de compatibilité | ~20 s         |
| `perf`    | budgets Playwright + Lighthouse mobile/desktop (accueil, détails, lecture)                                | ~4 min        |
| `visual`  | captures 390/1440/1920 + états, `html-validate`, 7 règles mécaniques                                      | ~2 min        |
| `e2e`     | Playwright chromium (596 tests, dont axe a11y)                                                            | ~7 min        |
| `drop-in` | notre `/web` dans les vraies images jellyfin 12.4 **et** ferrofin 1.5.3, 30 parcours                      | ~7 min        |

Hors PR : `matrix` (nocturne, firefox + webkit), `drift` (hebdomadaire, pin → dernière
release), `release-watch` (quotidien, une issue par nouvelle release).

### Ce que la porte d'identité d'API garantit

`parity/api-reference.json` liste les endpoints que la release appelle vraiment (dérivés de
`jellyfin-apiclient@1.11.0` + appels SDK directs + `getUrl`, provenance vérifiée hors
réseau). `scripts/api-identity.mjs` extrait par **AST TypeScript** les `run({method,path})`
de nos 20 domaines et compare :

- un endpoint de la référence est **conforme** ;
- un endpoint absent doit être déclaré dans `parity/api-extensions.json` avec une raison et
  une date, sinon **échec** — et une exception morte fait aussi échouer ;
- un endpoint de la référence que nous n'appelons pas est un **manque** : dette visible,
  pas un échec (51 aujourd'hui).

## 5. Le processus, en une page

`docs/agents/WORKFLOW.md` est la référence détaillée. L'essentiel :

1. **Une issue = une PR = un worktree.** Une branche par issue, créée depuis `origin/main`.
2. **TDD** : test rouge, puis implémentation. Pas d'implémentation avant un test qui échoue.
3. **Parité mesurée** : un comportement se vérifie contre le code de la release (chemin cité),
   pas contre une intuition ; les scripts donnent les chiffres.
4. **PR** : corps avec quoi / pourquoi / preuves / rollback ; `Closes #<issue>`.
5. **Revue puis squash merge** par le relecteur (pas par l'agent) ; `main` local mis à jour
   par `git pull --rebase` après merge.
6. **Interdits** : seuil ou budget relevé pour faire passer une porte ; `any` non justifié ;
   `@ts-ignore` ; secret en clair ; `localStorage` hors clés documentées ; pousser sur `main`.
7. **Si un agent ne progresse plus** (aucun appel d'outil pendant ~20 min sur un build ou un
   `gh`, ce qui est déjà arrivé), le travail **en cours doit être commité sur sa branche**
   avant de l'arrêter — un worktree non commité est perdu.

## 6. État au 2026-12-09 (vérifié)

| Mesure            | Valeur                                                                                    | Source                    |
| ----------------- | ----------------------------------------------------------------------------------------- | ------------------------- |
| `main`            | `626166f`, CI verte, 0 PR ouverte (hors draft #238)                                       | `gh run list`             |
| Routes            | **55/68 sans divergence**, 3 divergences assumées, 10 non-jouables                        | `parity/routes-report.md` |
| Contrat API       | **91/116 exercées** contre le serveur, 25/116 locales par conception, **0 non-exerçable** | `parity/api-report.md`    |
| Identité d'API    | **206/211** méthodes conformes, **5 écarts justifiés** (0 non justifié), **51 manques**   | `parity/api-identity.md`  |
| Drop-in           | **30/30** parcours sur jellyfin 12.4 + ferrofin 1.5.3, 0 résidu                           | `parity/dropin-report.md` |
| Lighthouse mobile | accueil 0,78–0,80 ; détails 0,75–0,77 (seuil 0,72) ; lecture 0,79                         | `perf` CI                 |
| Plugins actifs    | `rating` (config par défaut)                                                              | `static/config.json`      |

Divergences de routes : `/queue` (écart produit assumé) et deux erreurs console propres à la
référence (`/dashboard/users`, `/userprofile`) — détail et justification dans l'ADR-0015.

Écarts d'API justifiés : `getIntros`, `getPerson`, `syncPlayStop`, `updateUserItemRating`,
`setUserItemRating` — chacun avec sa raison et sa preuve serveur dans
`parity/api-extensions.json`.

## 7. Ce qui reste à faire

### P0 — terminer le plugin Simkl (issue #237, draft PR #238)

La branche `feat/237-simkl-plugin` contient un travail **commité et vert en unitaires**
(58 tests, `check` à 0 erreur) mais **non joué sur les portes complètes** :

- contrat de plugins généralisé en **slots multiples** (`details-actions`,
  `preferences-section`) ;
- `src/lib/plugins/events.ts` : bus typé (le plugin note émet, Simkl s'abonne) ;
- `src/lib/plugins/simkl/` : `model.ts` (**token et file par utilisateur** :
  `sveltefin.simkl.token.<userId>`), `api.ts` (PIN flow, `POST /sync/ratings`,
  `POST /sync/ratings/remove`), `sync.svelte.ts`, `SimklSettings.svelte` (bloc Connexions :
  code PIN, URL, compte à rebours, déconnexion), `SimklPending.svelte` (indicateur) ;
- bloc branché dans `PreferencesMenuPage` — **pas de route ajoutée** (la porte de parité
  compare nos routes à celles de la release).

Reste, dans cet ordre : portes complètes (lint, build, e2e, visuel, perf, drop-in, parity) ;
e2e « plugin actif → noter 8 → écriture Jellyfin puis push Simkl » et « plugin inactif →
aucune requête » ; ADR-0017 ; README ; puis la preuve réelle (§8).

### P1 — preuve réelle Simkl (bloquée par Thomas)

Il manque **son `client_id`** (Simkl → Developer settings). Le contrat à respecter est
vérifié dans `api.simkl.org/openapi.json` : PIN flow sans `client_secret`, notes **entiers
1–10**, retrait par `/sync/ratings/remove` (jamais 0), `client_id`/`app-name`/`app-version`
et `User-Agent` à chaque appel. Le jour où il le fournit : brancher la clé dans
`static/config.json` (`sveltefin.simkl.clientId`), lancer le PIN flow dans les préférences,
poser une note réelle, vérifier qu'elle apparaît sur simkl.com.

### P2 — bascule sur son cluster (reportée par lui)

Prévu, jamais lancé : remplacer `/web` par le nôtre dans son Jellyfin k3s. Procédure à
suivre le jour où il donne le go :

1. **état live d'abord** (le diff préparé à l'avance serait périmé) ;
2. diff des values (volume en lecture seule sur `/jellyfin/jellyfin-web`, `strategy: Recreate`,
   `recreate` si le PVC est RWO) ;
3. montrer le diff **avant** d'appliquer ; rollback = retirer le volume, l'image d'origine
   reprend son `/web` intact.

### P3 — marges et finitions (optionnel, non bloquant)

- **Lighthouse** : la marge sur détails mobile est mince quand le runner est chargé
  (0,75–0,77 pour un seuil à 0,72). Passer à 3 runs + médiane rendrait la mesure plus
  robuste, **sans toucher au seuil**.
- **Pull Simkl** (Simkl → local) : incrément séparé, à ne faire que si Thomas y voit un
  intérêt ; il faut alors décider qui gagne en cas de conflit.
- **Renovate** : l'app GitHub n'est pas installée ; le dashboard fonctionne, seules les
  vulnérabilités et les digests passent automatiquement.
- **Menus de préférences** : le bloc « Connexions » est le premier usage de
  `preferences-section` ; les autres pages de préférences n'ont pas encore de slot.

## 8. Dette connue et limites assumées

- **51 endpoints de la référence non appelés** (`parity/api-identity.md`). C'est de la dette
  visible, pas une exemption : chaque fonctionnalité qui en a besoin les ajoute.
- **5 écarts d'API déclarés** (voir §6), tous prouvés servis par le serveur 12.4.
- **3 divergences de routes** (ADR-0015), dont une divergence produit assumée (`/queue`).
- **Lighthouse sous charge** : le score absolu dépend du runner ; comparer avant/après à
  charge comparable, et lire `mainthread-work-breakdown` avant d'accuser un ajout.
- **`release-watch` n'a jamais ouvert de vraie issue** : le chemin est testé (#229), mais il
  ne s'exercera qu'à la prochaine release upstream.
- **Le clone `.cache/jellyfin-web`** est nécessaire aux scripts de parité ; il n'est pas
  committé et se recrée avec `parity-inventory`.
- **Pas de backend** : le client est statique. Toute intégration (Simkl) vit donc dans le
  navigateur de l'utilisateur, avec son token local.

## 9. Pièges déjà payés (ne pas les repayer)

1. **`bun test` nu ≠ `bun run test`** : il manque `--conditions browser`, 338 faux échecs.
2. **Playwright** : un `launchOptions.args` Chromium posé sur `use` racine part vers **tous**
   les moteurs et fait échouer WebKit au lancement. Toujours au niveau du projet `chromium`.
3. **Un plugin chargé par `await import()` au montage** coûte 0,07 de score Lighthouse mobile
   et +190 ms de TBT : import statique dans le chunk de route, jamais après le premier rendu.
4. **`git fetch --depth 1` sur un clone complet le rend superficiel** : le compte de commits
   d'un rapport saute (595 → 3283). `--depth` seulement si le clone est déjà superficiel.
5. **`docs/COMPATIBILITY.md` est dans `.prettierignore`** : Prettier réaligne les tables du
   bloc généré et `compatibility.mjs --check` échoue sur un contenu identique.
6. **Axe** : un bouton dont le texte visible (« 8/10 ») n'est pas inclus dans son
   `aria-label` déclenche `label-content-name-mismatch`. Le nom doit contenir le texte.
7. **`gh` et les accents graves** : un corps de PR ou de commentaire entre accents graves est
   interprété par le shell. Toujours `--body-file`.
8. **e2e média en local** : le drapeau d'autoplay est nécessaire (33 échecs sinon), et la
   suite complète en parallèle est sensible à la charge (échecs qui passent en isolation).
9. **`a.b.c` de kustomize/Argo** : hors sujet ici, mais le repo homelab a ses propres pièges.
10. **Après un merge** : `gh pr merge` ne met pas `main` local à jour → `git pull --rebase`
    avant de repartir, sinon la PR suivante naît `BEHIND`.
11. **Un agent qui poll un `gh run view` peut rester bloqué indéfiniment** : préférer un
    script de boucle avec timeout, et commiter le travail avant d'arrêter l'agent.
12. **Vérifier tous les checks avant merge** : deux merges avec un check rouge ont laissé
    `main` cassée.

## 10. Où chercher quoi

- **Politique de version et de bump** : `docs/COMPATIBILITY.md`.
- **Pourquoi telle décision technique** : `docs/adr/` (0001 → 0016 ; le prochain est 0017).
- **Ce qui est mesuré, et comment** : `PARITY.md`, `parity/*.md`, `docs/perf.md`,
  `docs/a11y.md`, `docs/device-matrix.md`.
- **Comment installer / déployer** : `docs/INSTALL.md`.
- **Processus des agents** : `docs/agents/WORKFLOW.md`.
- **Historique daté du projet** : `docs/HISTORY.md` ; liste exhaustive des PR : `CHANGELOG.md`
  (généré).
