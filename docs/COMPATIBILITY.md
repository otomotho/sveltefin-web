# Compatibilité et politique de bump

Ce document répond à une seule question : **quelle version de `sveltefin-web` correspond à
quelle `jellyfin-web`, et à quel serveur Jellyfin**. Le tableau plus bas est généré depuis
`version.json` à chaque tag ; la politique qui suit est éditoriale.

## Matrice

<!-- compatibility:start -->

| Version | Référence `jellyfin-web` | Version amont | Serveur Jellyfin | Sortie |
|---|---|---|---|---|
| `13.0.0` | `6d967b1` | `13.0.0` | `12.4.x` | 2026-12-05 |
| `12.4.0+25` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-25 |
| `12.4.0+24` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-20 |
| `12.4.0+23` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+22` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+21` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+20` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+19` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+18` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+17` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-19 |
| `12.4.0+16` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-15 |
| `12.4.0+15` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-15 |
| `12.4.0+14` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-15 |
| `12.4.0+13` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+12` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+11` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+10` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+9` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+8` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-13 |
| `12.4.0+7` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+6` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+5` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+4` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+3` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+2` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-12 |
| `12.4.0+1` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-11 |
| `12.4.0` | `0a580ce` | `12.4.0` | `12.4.x` | 2026-12-10 |

<!-- compatibility:end -->

- **Version** : la nôtre, taguée `v<version>`.
- **Référence `jellyfin-web`** : le commit épinglé dans `version.json` au moment de la sortie.
  C'est contre lui que `PARITY.md`, le contrat API et les routes ont été mesurés.
- **Version amont** : la version déclarée par la référence (`package.json`), pas une supposition.
- **Serveur Jellyfin** : la version du serveur réellement utilisée par les portes
  (drop-in, contrat API, dual-run), pas une plage théorique.

Régénération : `node scripts/compatibility.mjs` (et `--check` en CI). Ne pas éditer le
tableau à la main.

## Canal stable et consommation

Le numéro ne dit pas, à lui seul, ce qu'il faut déployer.

- `12.4.0+N` est un **build** de la base `12.4.0` : `+N` est un compteur incrémental, pas une
  version majeure. SemVer ignore les métadonnées de build dans l'ordre des versions : un tri
  automatique peut donc classer `13.0.0` avant `12.4.0+18`, alors que `13.0.0` est plus
  ancienne et correspond à une autre ligne de compatibilité.
- Le **canal stable** est la release GitHub marquée `Latest` (ordre chronologique), jamais
  « le plus grand tag ».
- Un consommateur (script, ArgoCD, job de fetch) **épingle une version exacte**
  (`v12.4.0+18`) ou un digest d'image, et ne résout jamais « la plus grande version ».
- Une version publiée n'est jamais réécrite : un nouveau build prend le `+N` suivant.

## Politique de référence : on épingle les releases

Depuis le 2026-12-06, la référence est **la dernière release publiée** de
`jellyfin/jellyfin-web` (tag `vX.Y`, commit du tag), **pas** `master`. `master` reste un
**canal de veille** : on le mesure, on ne l'épingle pas.

Conséquences, dans l'ordre :

- **Notre numéro de version suit la release épinglée** : la **base** de
  `version.json.version` est `reference.version`. Épingler `v12.4` publie
  `sveltefin-web 12.4.0`. Un correctif de notre client sans nouvelle release amont est un
  **build** de cette base, avec des métadonnées SemVer : `12.4.0+1`, `12.4.0+2`… (tag
  `v12.4.0+1`). On **ne prend jamais un numéro que l'amont pourrait publier** — un `12.4.1`
  maison est interdit, il entrerait en collision avec une future release `jellyfin-web`.
  Quand l'amont sort `12.4.1`, la base devient `12.4.1` (et nos correctifs éventuels
  `12.4.1+1`). Le passé `13.0.0` reste dans l'historique : c'était une preview alignée sur
  master, pas une release amont.
- **Le compte de membres API et le contrat HTTP se mesurent sur la release.** « API
  strictement identique » signifie identique à ce que la release amont appelle, pas à ce
  qu'un commit de master appellera un jour.
- **Un écart entre notre implémentation et la release n'est admis que s'il est interne**
  (mécanisme : notre couche typée remplace l'apiclient, nos helpers locaux, notre routage
  hash, etc.). Il est déclaré dans `parity/api-catalog.json` (statut `local`) et dans
  l'ADR-0015. **Jamais sur le contrat HTTP lui-même** : une route servie par la release et
  pas par nous, ou un endpoint que nous n'appelons pas de la même façon, est un écart à
  corriger, pas à assumer.
- **Cette règle est mesurée, plus seulement déclarée (#226).** `node scripts/api-identity.mjs
  --check` extrait, pour chaque méthode publique de `src/lib/api`, l'endpoint qu'elle
  appelle (`run({ method, path })`) et le compare aux endpoints que la release appelle
  (`parity/api-reference.json`, dérivé de `jellyfin-apiclient` épinglé, des appels SDK
  directs et des `getUrl` des sources amont). Le rapport `parity/api-identity.md` donne le
  compte **conformes / écarts justifiés / manques**. Un endpoint inconnu de la release
  échoue tant qu'il n'est pas déclaré dans `parity/api-extensions.json` (une entrée par
  couple méthode × endpoint, avec raison et date) ; une exception qui ne correspond plus à
  un écart échoue aussi. Un manque reste visible dans le rapport : c'est de la dette, pas
  une exemption. La preuve serveur des chemins legacy alignés est une sonde du harnais
  `qa/api-contract` (`apiIdentityLegacyRoutes`), pas une lecture de code.
- **Le delta release → master est de la veille, pas du travail.** `parity/drift-report.md`
  décrit « ce que master a déjà et que la release n'a pas encore ». C'est la matière du
  prochain bump de release, jamais une raison d'épingler master.

## Quand bouger la référence

La règle dépend de **ce qui** a changé, pas du nombre de commits.

| Changement constaté dans la release | Décision | Pourquoi |
|---|---|---|
| Traductions, documentation, CI amont, dépendances internes | **Bump automatique** si les portes passent | aucun comportement observable n'est concerné |
| Ajout de locales, changements de plugins client | **Bump automatique** après revue du rapport de dérive | la parité se mesure, elle ne se code pas |
| **Route** ajoutée, retirée ou renommée | **Revue obligatoire**, jamais automatique | une route manquante casse la promesse drop-in |
| **Membre API** ajouté, retiré ou dont la forme change | **Revue obligatoire** | le contrat API est le cœur de la parité |
| Fichier d'un écran que nous implémentons (dashboard, home sections, lecture) | **Revue obligatoire** avec reproduction du changement | c'est là que la dérive coûte, et ça ne se voit pas dans un compte |
| Nouvelle release mineure (`v12.x`) | **Bump** : nouvelle référence, `version.json.version` suit | c'est le rythme normal de la politique |
| Nouvelle série majeure du **serveur** (13.x) | Nouvelle série de versions et plan de migration | la compatibilité serveur est une promesse séparée |

Trois garde-fous :

1. **Le pin ne bouge jamais sans les portes.** Un bump qui ne passe pas `parity`, `routes`,
   `api` ou `drop-in` n'est pas un bump, c'est une régression.
2. **Le rapport de dérive est joint à la décision.** `parity/drift-report.md` doit être
   attaché à la PR ou à l'issue qui propose le bump — décider sans les chiffres est exclu.
3. **`master` n'est jamais épinglé.** Si une capacité de master manque à la release, elle
   attend la release suivante ; l'anticiper romprait la promesse « ce que la release sert ».
   Ce n'est pas une consigne morale : `parity-drift` enregistre si la cible est taguée
   (`reference.master.release`) et `drift-decide` refuse le bump mécanique sinon — un statut
   inconnu vaut « non ». Le job `drift` vise `--latest-tag` (dernière release publiée), pas
   `origin/master`.

## Boucle complète : release amont → nôtre

Une seule chaîne, du tag amont à notre release. Les deux premiers étages sont des jobs GitHub,
les portes sont la CI ; le merge et le tag restent des actes humains.

```
jellyfin-web publie v12.4
        │
        ▼
① release-watch   (quotidien, 05:17 UTC)
        │  release > version.json.reference.version (semver, pas lexical)
        ▼
   issue « [release] jellyfin-web v12.4 »   ← une par version, mise à jour, jamais dupliquée
        │
        ▼
② Drift           (lundi 06:00 UTC, ou à la demande)
        │  mesure pin → release : routes, API, locales, plugins, fichiers d'écran
        ├── dérive mécanique  → PR `chore(parity): bump reference …` (automatique)
        └── dérive fonctionnelle → issue `[drift] Décision requise` (revue humaine)
        │
        ▼
③ Portes          (sur la PR, par la CI)
        │  bun run test / check / build, parity-freshness, compatibility --check,
        ▼  puis la matrice : qa/parity, contrat API, drop-in
④ Tag `v<notre_version>` sur `main`   (revue humaine du merge)
        │
        ▼
⑤ Release de `sveltefin-web`          (matrice de ce document régénérée)
```

### Qui décide quoi

| Étape                  | Automatique                                               | Revue humaine                                          |
| ---------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| ① Détecter une release | détection, corps de l'issue, déduplication par titre      | —                                                      |
| ① Fermer l'issue       | jamais : un run ne rouvre pas une issue fermée            | décider d'ignorer la release, puis fermer en le disant |
| ② Classer la dérive    | comparaison aux catégories (routes, API, plugins, écrans) | —                                                      |
| ② Bump mécanique       | PR ouverte par le job `drift`, portes en CI               | merge de la PR                                         |
| ② Bump fonctionnel     | jamais de PR : issue de décision                          | implémenter, assumer, ou différer                      |
| ③ Portes               | exécution et blocage du merge                             | —                                                      |
| ④ Tag et release       | rien : le tag est un acte explicite                       | créer le tag après merge                               |
| ⑤ Matrice              | régénération (`node scripts/compatibility.mjs`)           | vérifier la ligne publiée                              |

### La veille des releases (`scripts/release-watch.mjs`)

- **Source** : API GitHub Releases (`releases?per_page=50`), `fetch` natif, aucune dépendance.
- **Comparaison** : sémantique sur `version.json.reference.version` — `12.10 > 12.9`, une
  pré-release ou un draft ne compte pas, `v12.4` vaut `12.4.0`. Un pin de `master`
  (`13.0.0`) est donc considéré en avance sur les releases `12.x`, ce qui est voulu.
- **Delta** : clone de référence présent et pin ancêtre du tag → `collectDrift()` de
  `scripts/parity-drift.mjs` (commits, fichiers, routes, API, locales, plugins) ; sinon API
  Compare (commits, fichiers classés par priorité) ; sinon **« delta non mesurable »** avec la
  raison. Jamais de delta inventé.
- **Déduplication** : titre stable `[release] jellyfin-web vX.Y`, recherche dans les issues
  ouvertes **et** fermées. Une issue fermée n'est pas rouverte : la décision d'ignorer une
  release reste une décision.
- **Échec visible** : API Releases injoignable, `reference.version` non semver, écriture
  refusée → code 1 et étape rouge. Une release absente → code 0, aucune écriture.

Vérification manuelle, sans écrire sur GitHub : `node scripts/release-watch.mjs --dry-run`
(le corps complet qui serait publié est affiché). Pour prouver la détection sur une version qui
n'existe pas :

```
node scripts/release-watch.mjs --dry-run --simulate-release v12.5 --pin-version 12.4.0
```

(`--pin-version` simule le pin réaligné sur `v12.4`, sinon `13.0.0` est déjà en avance — et le
script le dit au lieu de fabriquer une issue.)

## Quand la référence casse quelque chose

Si un changement de la release contredit notre implémentation, l'ordre est :

1. **Suivre** la release (c'est la promesse du projet), avec le test qui le prouve.
2. Si suivre est impossible ou coûteux, **documenter la divergence** dans un ADR et dans
   `parity/routes-report.md` ou `parity/api-report.md` — en distinguant explicitement un
   écart **interne** (mécanisme) d'un écart **de contrat HTTP** (à corriger).
3. Jamais rester dans un état où le rapport affirme une parité qui n'existe plus : un
   `pass` mensonger est pire qu'une divergence listée.
