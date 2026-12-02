# ADR-0003 — Stratégie de parité : double exécution contre un serveur réel

- **Statut** : accepté
- **Date** : 2026-12-02
- **Contexte** : « 1:1 » doit être une mesure, pas une intention. La référence est une SPA
  qui parle à un serveur Jellyfin ; un mock ne prouve pas la compatibilité.

## Décision

Trois niveaux de preuve, du moins cher au plus cher :

1. **Unités** — Vitest + Testing Library + MSW : composants, stores, formatage, décisions
   de lecture. Rapide, tourne à chaque commit.
2. **Contrat API** — chaque méthode des 108 est exercée contre un serveur Jellyfin réel
   (conteneur jetable, bibliothèque de fixtures), avec assertions de forme de réponse
   (schéma OpenAPI) et de paramètres envoyés.
3. **Double exécution Playwright** — le même scénario est joué sur le build de référence
   (`jellyfin-web` figé) puis sur le nôtre, contre le **même** serveur. On compare :
   - la séquence des appels API (méthode, chemin, query, corps) ;
   - l'état DOM utile (rôles/textes/attributs stables, pas le markup brut) ;
   - les captures d'écran (seuil de diff, zones dynamiques masquées).

Une issue n'est « parité » que si les trois niveaux pertinents passent. Un screenshot qui
ressemble à la référence sans trace API identique ne vaut rien.

## Règle bloquante

Aucune PR qui touche `src/` n'est mergée sans le scénario **dual-run** correspondant :
le même parcours joué sur `jellyfin-web` puis sur notre build, contre le même serveur, avec
la trace API et les captures attachées à la PR. Un test unitaire seul, un screenshot seul ou
une case cochée ne tiennent pas lieu de preuve de parité. Si une issue ne peut pas encore
avoir de scénario (brique interne sans écran), la PR doit l'expliquer et livrer à la place
un test de non-régression qui sera branché au harnais à l'issue suivante.

## Conséquences

- Un `docker-compose.qa.yml` unique lance : serveur Jellyfin + fixtures + référence +
  notre build + Playwright.
- Chaque scénario produit un artefact (`traces/*.json`, `diffs/*.png`) attaché à la PR :
  la preuve est dans la PR, pas dans une case cochée.
- Les fixtures sont versionnées (petite médiathèque : 1 film 4K HEVC, 1 film 1080p H.264,
  1 série multi-saisons, 1 album FLAC, 1 livre, 1 chaîne Live TV factice).
- Le serveur de test est **jetable** (conteneur, base vide à chaque run). La prod de
  Thomas (`jellyfin.beerlover.live`) ne sert qu'à un test de fumée final en lecture seule,
  jamais aux tests destructifs.
