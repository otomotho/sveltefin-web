# Flux de travail — issue → PR → sous-agent → revue → merge

Un seul chemin, applicable à toutes les issues. Pas de raccourci, pas de PR fourre-tout.

```
issue (1 milestone) → sous-agent (1 branche) → 1 PR → revue LLM → squash merge
```

## 1. Sélection de l'issue

- Une issue n'est prise que si elle est **débloquée** (dépendances fermées) et dans la
  vague courante.
- Le sous-agent **lit l'issue en entier**, les ADR et les fichiers de référence cités.
  Il ne devine pas : si un critère d'acceptation est ambigu, il commente l'issue et
  s'arrête.

## 1 bis. Un worktree par agent

Aucun agent ne travaille dans le checkout principal. `main` est une copie de référence,
en lecture seule pour les agents.

```sh
# ouvre l'espace de travail isolé de l'issue 12
scripts/wt-new.sh 12 search-hints
# → /Users/thomo/Documents/sveltefin-web.wt/12-search-hints
cd /Users/thomo/Documents/sveltefin-web.wt/12-search-hints
```

- Le worktree porte la branche `feat/<issue>-<slug>`, créée depuis `origin/main`.
- Au démarrage : `scripts/issue-start.sh <issue> <slug>` pose le label `status/in-progress`
  et commente l'issue. Sans ça, un milestone reste à 0 % (GitHub ne compte que les issues
  fermées) et personne ne voit que le travail a commencé.
- **Un seul agent par worktree.** Deux issues = deux worktrees, jamais deux sur la même.
- Les dépendances (`node_modules`) et les artefacts sont locaux au worktree : on n'installe
  jamais depuis le checkout partagé.
- Après merge : `scripts/wt-rm.sh <issue>` (refuse si non commité ou non mergé).
- Le checkout principal sert à lire, créer les issues et merger — pas à coder.

## 1 ter. Environnement : dev local, Docker seulement pour la QA

- **Développement 100 % local** sur le Mac, dans le worktree : `bun run dev`, `bun run test`,
  `bun run check`, `bun run build`. Aucun aller-retour vers l'hôte Docker pour coder.
- **Docker ne sert qu'à la porte QA** (`parity-smoke`, `parity-full`, `dropin`) : serveur
  Jellyfin jetable + référence + notre build + Playwright. Ces conteneurs tournent sur
  `docker-hosts` (10.50.20.12), seul runtime Docker disponible, et produisent des artefacts
  rapportés dans la PR. Le poste n'a jamais besoin de Docker.
- Un agent qui a besoin de la QA Docker depuis un worktree utilise le script dédié
  (livré en M0-07) ; il ne rsync pas son worktree en boucle pour développer.

## 2. Règles du sous-agent (brief)

À coller tel quel dans le prompt du sous-agent :

> Tu implémentes **une seule issue** du repo `sveltefin-web`.
>
> - Travaille **uniquement dans ton worktree** (`scripts/wt-new.sh <n> <slug>`), sur la
>   branche `feat/<numéro>-<slug>`. Ne touche jamais au checkout principal ni à `main`.
> - Dev **en local** : `bun run dev` / `bun run test` / `bun run check` / `bun run build` dans
>   le worktree. La QA Docker (Playwright + serveur jetable) est une porte, pas une boucle
>   de développement.
> - **TDD strict** : commit `test: red — <comportement>` qui échoue avant toute
>   implémentation, puis `feat: <comportement>` qui le fait passer. Pas d'implémentation
>   avant un test rouge.
> - Périmètre : uniquement les fichiers nécessaires à l'issue. Aucune refactorisation
>   opportuniste, aucune dépendance nouvelle sans ADR.
> - Parité : la référence est la release épinglée dans `version.json` (`jellyfin-web@v12.4` = `0a580ce`, voir `docs/COMPATIBILITY.md`) ; chaque comportement est vérifié
>   contre son code (chemin cité dans l'issue), pas contre ton intuition.
> - Interdits : `any` non justifié, `@ts-ignore`, `ssr`, `+server.ts`, copier-coller de
>   code JSX/JS de la référence, secrets en clair, `localStorage` hors des clés listées.
> - Portes à exécuter avant de pousser : `bun run check`, `bun run lint`, `bun run test`,
>   `bun run build`, plus le scénario Playwright de l'issue s'il existe.
> - Si l'issue touche un écran : rends les captures (3 breakpoints + états), **regarde-les**,
>   corrige les défauts visibles, joins-les à la PR. Sans images, la PR est incomplète.
> - PR : corps avec `Closes #<n>`, *quoi / pourquoi / comment vérifié*, captures et
>   artefacts de parité (trace API + diff), cases des critères d'acceptation cochées.
> - Si tu es bloqué > 30 min : commente l'issue avec le blocage précis, pousse ce qui est
>   vert, ouvre la PR en `draft`. N'improvise jamais hors périmètre.
> - **Ne jamais laisser du travail non commité.** Un agent peut s'arrêter en plein vol (c'est
>   arrivé : 20 h sans progression). Commite tôt, même en `wip(...)`, sur ta branche : un
>   worktree non commité est perdu, une branche poussée se reprend.
> - **Ne poll pas `gh run view` en boucle ouverte** : un appel peut se bloquer indéfiniment.
>   Utilise une boucle avec timeout, et commite avant d'attendre.

## 2 bis. Porte visuelle (le frontend se juge à l'écran)

Toute PR qui ajoute ou modifie un écran fournit, en plus des tests :

- 4 captures Playwright : **390×844**, **1440×900**, **1920×1080**, plus les états
  chargement / vide / erreur / focus clavier ;
- un rapport consultable (`qa/visual/<route>/index.html`) listant les captures ;
- **0 erreur `html-validate`** sur le DOM rendu (pas seulement sur le source) et 0 erreur
  console.

Le sous-agent **ouvre lui-même ses captures** avant de demander la revue et corrige ce
qu'il voit : texte coupé, débordement, alignement, focus invisible. Le relecteur LLM les
ouvre ensuite et applique `docs/DESIGN.md` comme critère d'acceptation. Une capture absente
rend la PR incomplète ; un défaut visible la fait refuser, même si la CI est verte.

## 2 ter. Étendre la couche API (autorisé, encadré)

`src/lib/api/` est **notre** code. Une PR qui a besoin d'un endpoint absent l'ajoute de
façon **additive** dans la même PR :

- même pipeline `run()` (trace, timeout, `AbortSignal`, erreurs discriminées) ;
- appels SDK typés (`getLibraryApi`, `getShowApi`…), pas de chemin réécrit à la main ;
- tests MSW sur les paramètres exacts et la trace ;
- ajout documenté dans la PR (« +N lignes, même pipeline »).

L'interdiction porte sur les **contournements** — SDK ou `fetch`/`axios` hors de
`src/lib/api/` — pas sur la croissance de la couche.

**`PARITY.md` et `parity/*.json` sont générés, et tu DOIS les régénérer dans ta PR** dès que
`node scripts/parity-inventory.mjs --check` échoue (méthode API nouvellement couverte,
compte inchangé). Commande : `bun run parity:report`, puis commit des fichiers modifiés.
Sans ça, `main` passe au rouge juste après ton merge — et ça envoie un mail d'échec inutile. Pas besoin d'issue prérequis : #11
(`getPublicSystemInfo`), #12 (`logoutSession`) et #19 (resume/next-up/latest) suivent ce
chemin.

## 3. Revue (le LLM merge)

Avant tout merge, dans cet ordre :

1. **Critères** — chaque case de l'issue est vérifiée dans le diff, pas dans le récit.
2. **Tests** — les tests couvrent le comportement annoncé et échouent si on retire
   l'implémentation (test de mutation manuel sur le point clé).
3. **Diff** — pas de fichier hors périmètre, pas de dépendance surprise, pas de dette
   silencieuse (`ponytail:` commenté si volontaire).
4. **Portes** — CI verte et re-vérifiée après rebase sur `main`.
5. **Parité** — trace API et captures attachées ; comparaison avec la référence lisible.
6. Commentaire de revue (`gh pr review --comment`) : verdict + points bloquants, puis
   squash merge avec le titre de l'issue.

Un merge sans revue explicite est interdit, même si la CI est verte.

## 4. Après merge

- `PARITY.md` et `parity/*.json` sont régénérés (le workflow le fait ou l'issue suivante
  le porte).
- L'issue est fermée par `Closes`, le milestone avance ; les issues débloquées sont
  annoncées dans le rapport de fin de vague.
- Toute divergence assumée avec la référence est écrite dans l'ADR concerné, jamais
  seulement dans un commentaire de PR.
