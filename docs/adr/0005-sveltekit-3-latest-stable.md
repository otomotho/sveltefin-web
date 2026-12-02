# ADR-0005 — SvelteKit 3.4.1 (latest stable) au lieu de 2.x

- **Statut** : accepté
- **Date** : 2026-12-02
- **Remplace** : la mention « SvelteKit 2 » du plan initial

## Contexte

La demande initiale disait « SvelteKit 2 ». Au moment du démarrage, la dernière version
stable publiée est **3.4.1**. Décision humaine : partir sur la dernière stable, pas sur une
majeure déjà remplacée.

## Contraintes vérifiées

SvelteKit 3.4.1 exige :

| Peer | Version retenue |
|---|---|
| `vite` | `^8.0.12` → **8.4.1** |
| `svelte` | `^5.57.1` → **5.59.2** |
| `typescript` | `^6.0.0` → **6.x** |
| `@sveltejs/vite-plugin-svelte` | `^7.0.0` → **7.3.2** |

`@sveltejs/adapter-static` 4.0.1 est utilisé en mode SPA (`fallback: index.html`).

## Décision

- SvelteKit **3.4.1**, Svelte 5, TypeScript 6 strict, Vite 8.
- L'usage reste volontairement minimal (ADR-0001) : composants, build statique, aucun SSR,
  aucune fonction serveur, pas de `$app/navigation` pour les URLs produit. Cette surface
  réduite limite l'exposition aux changements de majeure.
- Le benchmark d'outillage (issue #1) mesure Kit 3.4.1, pas 2.x.

## Conséquences

- Pas de dette de migration 2 → 3 dès le premier commit.
- Les futures majeures de Kit se traitent comme un événement de maintenance (M8), pas comme
  une surprise.
- Si Kit 3 casse un point du banc d'essai (adapter, config), l'échec est documenté dans
  `docs/bench/toolchain.md` ; on ne revient pas silencieusement à 2.x.
