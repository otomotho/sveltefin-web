# Gate contrat API — 116 membres de `parity/api.json`

Preuve que chaque membre `apiClient.*` utilisé par `jellyfin-web` au commit épinglé de `version.json` est
exercé par notre client (`src/lib/api`) contre un **vrai serveur Jellyfin
jetable**. Aucun mock : une requête réelle, une assertion sur ce qui est envoyé
et sur ce qui revient.

```sh
# depuis le Mac, Docker sur l'hôte QA
node qa/api-contract/run.mjs --host thomo@10.50.20.12

# CI / poste avec Docker local
node qa/api-contract/run.mjs

# rapport statique (couverture + fraîcheur), sans réseau ni Docker
node scripts/api-report.mjs --check
```

## Ce que fait un run

1. copie `qa/` sur l'hôte Docker, réutilise le cache de médias du harnais
   dual-run (`~/.cache/sveltefin-parity/media`) ;
2. démarre **un** conteneur `jellyfin` (image épinglée de `qa/docker-compose.qa.yml`),
   port loopback éphémère ;
3. provisionne à froid (`qa/provision.mjs` : wizard, 5 bibliothèques, 17 items,
   3 comptes, états) et récupère `ids.json` ;
4. provisionne **Live TV** (`qa/lib/livetv.mjs` : tuner M3U + guide XMLTV montés
   sur `/livetv`, découverte attendue sur `GET /LiveTv/Channels` et
   `GET /LiveTv/Programs`, timeout borné) ;
5. ouvre un tunnel SSH, puis lance `bun qa/api-contract/contract.ts` ;
6. `docker compose down -v`, supprime le répertoire de travail et vérifie qu'il
   ne reste **aucun** conteneur, volume, réseau ni répertoire.

Le client parle à un proxy local (`observe.mjs`) qui **forwarde tout** vers le
serveur réel et enregistre méthode, chemin, query, en-têtes et corps. Il sert
aussi de tunnel WebSocket pour `/socket`. Les assertions portent donc sur la
requête exacte (pas seulement sur un `200`) et sur les champs discriminants du
DTO.

## Statuts du rapport

`parity/api-report.md` est généré depuis `parity/api.json` +
`parity/api-catalog.json` (une entrée par membre, dans l'ordre de l'inventaire) :

- **exercée** — requête réelle + DTO assertés ;
- **locale** — pas d'appel HTTP par conception (accesseur, helper d'URL,
  réglage local) ; l'équivalent réel de notre client est asserté ;
- **non-exerçable** — le serveur jetable ne peut pas fournir la capacité
  (genre musical absent des fixtures, aucun encodage actif à arrêter). La raison
  est re-mesurée à chaque run par une **sonde** ; si la capacité apparaît, le run
  échoue et le rapport doit être re-trié.

Le rapport donne le chiffre réel (exercées / locales / justifiées), pas un
« 116/116 » déclaratif. Les membres Live TV, longtemps « non-exerçables faute de
tuner », sont désormais exercés : le run provisionne un vrai tuner M3U et un guide
XMLTV (3 chaînes, ~140 programmes sur 24 h) avant de lancer les scénarios.

## Preuve des chemins alignés (#226)

Le gate `scripts/api-identity.mjs` compare les endpoints de notre client à ceux de
la release. Quand un chemin legacy de la release est aligné dans `src/lib/api`, la
preuve n'est pas une lecture de doc : la sonde `apiIdentityLegacyRoutes` du run
appelle chaque chemin sur le serveur 12.4 réel (GroupingOptions, LocalTrailers,
Configuration, Rating, avatar, mot de passe) et échoue si le serveur ne le sert
pas. Les deux méthodes gardées en exception (`GET /Persons/{name}`,
`POST /SyncPlay/Stop`) sont vérifiées par la même sonde.

## Extensions additives

Les méthodes de notre client absentes des 116 (`M4`, `M6`, `M7`) sont listées
séparément dans le rapport : elles distinguent la parité d'un ajout assumé.
`scripts/api-report.mjs --check` échoue si le rapport est périmé ou si une
entrée de `parity/api.json` n'est pas couverte ; c'est l'étape ajoutée au job
`parity` de la CI.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `run.mjs` | orchestration Docker/SSH, provisionnement, tunnel, nettoyage |
| `contract.ts` | exécuteur des 116 scénarios, sortie `ok/not ok/skip` |
| `scenarios.ts` | un scénario par membre, sondes de justification |
| `observe.mjs` | proxy observant (HTTP + upgrade WebSocket) |
| `lib.ts` | assertions de requête et contexte de scénario |
| `../lib/livetv.mjs` | fixtures et provisionnement Live TV partagés avec le harnais dual-run |
| `../fixtures/livetv/` | playlist M3U et catalogue de programmes versionnés |
| `../../parity/api-catalog.json` | mapping membre → statut, endpoint, raison |
| `../../parity/api-report.md` | rapport généré (116 lignes) |
