import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// adapter-static génère le fallback SPA avec des chemins absolus (/_app/...), même quand
// `paths.relative` vaut true : le fallback est rendu côté serveur pour une route inconnue.
// Le build doit pourtant être déposé dans /web et fonctionner sous n'importe quel sous-chemin,
// donc on réécrit les seules URL racine du fichier de fallback.
const file = resolve('build/index.html');
const source = readFileSync(file, 'utf8');

const relative = source
	.replace(/(\s(?:href|src)=")\/(?!\/)/g, '$1')
	// Un import dynamique doit commencer par ./ (sinon c'est un spécificateur nu).
	.replace(/import\("\/_app\//g, 'import("./_app/');

if (relative === source) {
	console.log('build/index.html: déjà relatif, rien à faire');
} else {
	writeFileSync(file, relative);
	console.log('build/index.html: assets racine réécrits en relatif');
}

const remaining = relative.match(/(?:href|src)="\/(?!\/)|import\("\/_app\//g);
if (remaining) {
	throw new Error(`Chemins absolus restants dans build/index.html : ${remaining.join(', ')}`);
}
