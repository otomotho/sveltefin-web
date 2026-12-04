#!/usr/bin/env node
/**
 * Estampille le build statique avec la version de `version.json` :
 *   - écrit `build/version.json` (endpoint statique vérifiable), identique au fichier source ;
 *   - ajoute `data-app-version` sur `<html>` dans `build/index.html`.
 *
 * Idempotent : relancer le script ne change pas le résultat. Échoue si le build
 * est absent ou si la version n'est pas celle de `version.json`.
 *
 * Usage : node scripts/stamp-version.mjs [--build <dir>]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { REPO_ROOT, formatVersionJson, readVersion, stampHtml } from './version.mjs';

const args = process.argv.slice(2);
const buildIndex = args.indexOf('--build');
const buildDir = resolve(buildIndex === -1 ? join(REPO_ROOT, 'build') : args[buildIndex + 1]);
const version = readVersion().version;

const indexPath = join(buildDir, 'index.html');
if (!existsSync(indexPath)) {
	console.error(`stamp-version : ${indexPath} absent (lancer le build avant).`);
	process.exit(1);
}

const stamped = stampHtml(readFileSync(indexPath, 'utf8'), version);
if (!stamped.includes(`data-app-version="${version}"`)) {
	console.error('stamp-version : balise <html> introuvable dans build/index.html.');
	process.exit(1);
}
writeFileSync(indexPath, stamped);

writeFileSync(join(buildDir, 'version.json'), formatVersionJson(readVersion()));

console.log(`stamp-version : ${buildDir} → data-app-version="${version}", version.json écrit.`);
