# Gate contrat API — 107 membres de `parity/api.json`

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
4. ouvre un tunnel SSH, puis lance `bun qa/api-contract/contract.ts` ;
5. `docker compose down -v`, supprime le répertoire de travail et vérifie qu'il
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
  (Live TV sans tuner, genre musical absent des fixtures). La raison est
  re-mesurée à chaque run par une **sonde** ; si la capacité apparaît, le run
  échoue et le rapport doit être re-trié.

Le rapport donne le chiffre réel (exercées / locales / justifiées), pas un
« 107/107 » déclaratif.

## Extensions additives

Les méthodes de notre client absentes des 107 (`M4`, `M6`, `M7`) sont listées
séparément dans le rapport : elles distinguent la parité d'un ajout assumé.
`scripts/api-report.mjs --check` échoue si le rapport est périmé ou si une
entrée de `parity/api.json` n'est pas couverte ; c'est l'étape ajoutée au job
`parity` de la CI.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `run.mjs` | orchestration Docker/SSH, provisionnement, tunnel, nettoyage |
| `contract.ts` | exécuteur des 107 scénarios, sortie `ok/not ok/skip` |
| `scenarios.ts` | un scénario par membre, sondes de justification |
| `observe.mjs` | proxy observant (HTTP + upgrade WebSocket) |
| `lib.ts` | assertions de requête et contexte de scénario |
| `../../parity/api-catalog.json` | mapping membre → statut, endpoint, raison |
| `../../parity/api-report.md` | rapport généré (107 lignes) |
