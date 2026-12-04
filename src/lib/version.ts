/**
 * Version de la release, injectée à la compilation depuis `version.json`
 * (voir `vite.config.ts` et `scripts/version.mjs`).
 *
 * Hors build Vite (tests `bun test`), la constante n'existe pas : le repli
 * `0.0.0-dev` évite un `ReferenceError` sans mentir sur la version livrée.
 */
export const APP_VERSION: string =
	typeof __SVELTEFIN_VERSION__ === 'string' ? __SVELTEFIN_VERSION__ : '0.0.0-dev';
