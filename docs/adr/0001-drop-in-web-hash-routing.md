# ADR-0001 — Drop-in `/web`, hash routing, build statique

- **Statut** : accepté
- **Date** : 2026-12-02
- **Contexte** : le client doit remplacer `jellyfin-web` dans une image `jellyfin/jellyfin` ou
  `mangoleaf/ferrofin`, sans changer le serveur ni les URLs existantes.

## Décision

1. Le build est un **SPA statique** (`@sveltejs/adapter-static`, `ssr = false`,
   `fallback: index.html`) déposé dans `/web`.
2. Le routage est un **hash router** : `#/home`, `#/details?id=…`, `#/dashboard/users`,
   `#!/…` (bang redirects) et les anciennes URLs `.html` sont acceptées et normalisées.
3. Tous les assets sont référencés en **relatif** ; `config.json` est lu à l'exécution,
   comme la référence (`fetch('config.json')`).
4. Les pages de configuration des plugins **serveur** restent chargées en iframe depuis
   `/web/configurationpage` : on ne réimplémente pas leur HTML.

## Conséquences

- SvelteKit est utilisé comme framework de composants et de build, **pas** comme serveur :
  aucune `+server.ts`, aucune `load` serveur, aucune fonction serverless.
- Le routeur SvelteKit (`$app/navigation`) n'est pas utilisé pour les URLs produit : un
  routeur maison traduit le hash en route typée. Les `href` restent des hash links, donc
  pas de rechargement complet.
- Les tests Playwright attaquent le build statique servi par `http.server`, puis le même
  build monté dans le conteneur Jellyfin (porte `dropin`).
- Pas de code splitting par route dépendant du serveur : découpage dynamique côté client
  uniquement.

## Alternatives écartées

- **Path routing SvelteKit natif** : URLs propres mais rupture des favoris, des liens
  internes de la référence et des pages de plugins.
- **Adapter Node / SSR** : impossible dans un conteneur qui ne sert que des fichiers, et
  inutile (tout l'état vient de l'API Jellyfin).
