#!/usr/bin/env node
// Génère `parity/routes-report.md` depuis `parity/routes.json` (la matrice) et
// `parity/routes-results.json` (le dernier run dual-run), puis vérifie la
// couverture du gate.
//
//   node scripts/routes-report.mjs            # écrit le rapport
//   node scripts/routes-report.mjs --check    # échoue si le rapport est périmé
//                                             # ou si une route manque
//
// `--check` est l'étape CI : aucun réseau, aucun Docker, aucune capture requise.
//
// Le run réel (deux clients, même serveur jetable) est `node qa/parity/routes.mjs`.
// Il écrit `parity/routes-results.json` ; ce script ne fait que le rendre lisible
// et vérifier qu'aucune route de la matrice n'a disparu.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROUTES_PATH = join(ROOT, 'parity/routes.json');
const RESULTS_PATH = join(ROOT, 'parity/routes-results.json');
const REPORT_PATH = join(ROOT, 'parity/routes-report.md');

const STATUSES = new Set(['pass', 'divergence', 'non-jouable']);
const STATE_ORDER = ['chargé', 'vide'];

function fail(message) {
	console.error(`routes-report: ${message}`);
	process.exit(1);
}

function readJson(path) {
	if (!existsSync(path)) fail(`fichier manquant : ${path}`);
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		fail(`JSON illisible (${path}) : ${error.message}`);
	}
	return parsed;
}

function escapeCell(value) {
	return String(value ?? '')
		.replace(/\|/g, '\\|')
		.replace(/\n+/g, ' ')
		.trim();
}

function routeStatus(states) {
	if (states.some((state) => state.status === 'divergence')) return 'divergence';
	if (states.every((state) => state.status === 'non-jouable')) return 'non-jouable';
	return 'pass';
}

const STATUS_RANK = { pass: 0, 'non-jouable': 1, divergence: 2 };

function statusesByRoute(results) {
	const byRoute = new Map();
	for (const entry of results.results) {
		const list = byRoute.get(entry.route) ?? [];
		list.push(entry);
		byRoute.set(entry.route, list);
	}
	const statuses = new Map();
	for (const [route, states] of byRoute) statuses.set(route, routeStatus(states));
	return statuses;
}

/**
 * Une régression est un statut qui empire par rapport aux résultats committés :
 * pass → non-jouable/divergence, non-jouable → divergence, ou une route/état qui
 * disparaît. Une amélioration ou une divergence déjà connue ne bloque pas.
 */
function compareResults(baseline, fresh) {
	const before = statusesByRoute(baseline);
	const after = statusesByRoute(fresh);
	const regressions = [];
	for (const [route, previous] of before) {
		const next = after.get(route);
		if (next === undefined) {
			regressions.push(`${route} : absent des nouveaux résultats (avant : ${previous})`);
			continue;
		}
		if (STATUS_RANK[next] > STATUS_RANK[previous]) {
			regressions.push(`${route} : ${previous} → ${next}`);
		}
	}
	if (regressions.length > 0) fail(`régression(s) de route : ${regressions.join(' ; ')}`);
	console.log(`routes-report: aucune régression (${before.size} routes comparées)`);
}

function validate(manifest, results) {
	if (!Array.isArray(results.results))
		fail('parity/routes-results.json doit contenir un tableau results');

	const manifestPaths = new Set(manifest.map((entry) => entry.path));
	const seen = new Set();
	for (const entry of results.results) {
		if (typeof entry.route !== 'string') fail('résultat sans route');
		if (!manifestPaths.has(entry.route)) fail(`route hors matrice : ${entry.route}`);
		const key = `${entry.route}\u0000${entry.state}`;
		if (seen.has(key)) fail(`résultat dupliqué : ${entry.route} [${entry.state}]`);
		seen.add(key);
		if (!STATUSES.has(entry.status))
			fail(`statut inconnu pour ${entry.route} [${entry.state}] : ${entry.status}`);
		if (entry.status !== 'pass' && (!Array.isArray(entry.reasons) || entry.reasons.length === 0)) {
			fail(`raison manquante pour ${entry.route} [${entry.state}] (${entry.status})`);
		}
		if (
			typeof entry.artifacts?.reference !== 'string' ||
			typeof entry.artifacts?.sveltefin !== 'string'
		) {
			fail(`chemin de capture manquant pour ${entry.route} [${entry.state}]`);
		}
	}

	// Chaque route de la matrice doit avoir au moins un état joué.
	const byRoute = new Map();
	for (const entry of results.results) {
		const list = byRoute.get(entry.route) ?? [];
		list.push(entry);
		byRoute.set(entry.route, list);
	}
	const missing = [...manifestPaths].filter((path) => !byRoute.has(path));
	if (missing.length > 0) fail(`routes absentes des résultats : ${missing.join(', ')}`);
}

function render(manifest, results) {
	const byRoute = new Map();
	for (const entry of results.results) {
		const list = byRoute.get(entry.route) ?? [];
		list.push(entry);
		byRoute.set(entry.route, list);
	}
	for (const list of byRoute.values()) {
		list.sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
	}

	const routes = manifest.map((entry) => {
		const states = byRoute.get(entry.path) ?? [];
		return { ...entry, states, status: routeStatus(states) };
	});

	const totals = routes.reduce(
		(acc, route) => {
			acc[route.status] += 1;
			return acc;
		},
		{ pass: 0, divergence: 0, 'non-jouable': 0 }
	);

	const lines = [];
	lines.push('# Routes — gate dual-run M8');
	lines.push('');
	lines.push(
		`Généré par \`node scripts/routes-report.mjs\` depuis \`parity/routes.json\` (${manifest.length} routes) ` +
			'et `parity/routes-results.json`. Ne pas éditer à la main.'
	);
	lines.push('');
	lines.push(
		`- Référence : \`jellyfin-web@${results.reference ?? 'inconnue'}\` ; run \`${results.run?.id ?? 'inconnu'}\` (${results.run?.mode ?? 'mode inconnu'}).`
	);
	lines.push(`- Viewport des captures : ${results.run?.viewports?.join(', ') ?? 'inconnu'}.`);
	if (Array.isArray(results.batches) && results.batches.length > 1) {
		lines.push(
			`- Lots fusionnés : ${results.batches.map((batch) => `\`${batch.id}\` (${batch.groups?.join(',') ?? '?'})`).join(', ')}.`
		);
	}
	lines.push(
		`- Matrice : ${routes.filter((route) => route.category !== 'wizard').length} routes après provisioning, ` +
			`6 routes de wizard jouées sur serveur froid ; ${results.results.length} cas route × état.`
	);
	lines.push('');

	lines.push('## Chiffre réel');
	lines.push('');
	lines.push(
		`- **${totals.pass}/${routes.length} routes sans divergence mesurée** ` +
			'(éléments structurants présents et comparables, aucune erreur console, aucun écran blanc) ;'
	);
	lines.push(
		`- ${totals.divergence}/${routes.length} divergences mesurées (détail ci-dessous, à assumer ou corriger) ;`
	);
	lines.push(
		`- ${totals['non-jouable']}/${routes.length} non-jouables sur le serveur jetable, avec la raison mesurée ` +
			'(garde de session de la référence, séquence du wizard, page de plugin vide).'
	);
	lines.push('');
	lines.push(
		`Ce n'est pas un « ${routes.length}/${routes.length} » : ${routes.length} routes sont inventoriées, ` +
			`${totals.pass} passent la comparaison, ${totals.divergence} divergent et ${totals['non-jouable']} ne peuvent pas ` +
			'être jouées contre ce serveur sans état supplémentaire.'
	);
	lines.push('');
	lines.push(
		'Les 68 entrées sont 65 routes d’écran + 3 routes auxiliaires (`/dashboard`, `/metadata`, `/configurationpage`).'
	);
	lines.push('');

	lines.push('## Matrice');
	lines.push('');
	lines.push('| # | Route | Catégorie | États | Statut | Scénario | Raison | Capture |');
	lines.push('| ---: | --- | --- | --- | --- | --- | --- | --- |');
	routes.forEach((route, index) => {
		const states = route.states.map((state) => `${state.state}=${state.status}`).join(', ');
		const scenarios = route.states.map((state) => `routes:${state.state}`).join(' + ');
		const primary = route.states[0];
		const reason =
			route.status === 'pass'
				? ''
				: escapeCell(
						route.states
							.filter((state) => state.status !== 'pass')
							.flatMap((state) => state.reasons ?? [])
							.slice(0, 2)
							.join(' ; ')
					);
		const capture = primary?.artifacts?.reference ?? '—';
		lines.push(
			`| ${index + 1} | \`${route.path}\` | ${route.category} | ${states} | **${route.status}** | ${scenarios} | ${reason} | \`${capture}\` |`
		);
	});
	lines.push('');

	const divergences = routes.filter((route) => route.status === 'divergence');
	lines.push('## Divergences mesurées');
	lines.push('');
	if (divergences.length === 0) lines.push('Aucune.');
	else {
		for (const route of divergences) {
			const reasons = route.states
				.filter((state) => state.status === 'divergence')
				.flatMap((state) => (state.reasons ?? []).map((reason) => `[${state.state}] ${reason}`));
			lines.push(`- \`${route.path}\` — ${reasons.join(' ; ')}`);
		}
	}
	lines.push('');

	const nonJouable = routes.filter((route) => route.status === 'non-jouable');
	lines.push('## Non-jouables (raison mesurée)');
	lines.push('');
	if (nonJouable.length === 0) lines.push('Aucune.');
	else {
		for (const route of nonJouable) {
			const reasons = [...new Set(route.states.flatMap((state) => state.reasons ?? []))];
			lines.push(`- \`${route.path}\` — ${escapeCell(reasons.join(' ; '))}`);
		}
	}
	lines.push('');

	lines.push('## Méthode et tolérance');
	lines.push('');
	lines.push(
		`Chaque route est jouée **deux fois** (référence \`jellyfin-web@${String(results.reference ?? 'inconnue').split(' ')[0]}\` figée, puis build Sveltefin) contre le **même** ` +
			'serveur Jellyfin 12.4 jetable, au même viewport 1440×900. Un client anonyme, un compte utilisateur et un compte ' +
			'administrateur sont ouverts une fois par client ; les routes publiques utilisent un contexte vierge. Les captures ' +
			'sont des artefacts de preuve, pas un diff pixel.'
	);
	lines.push('');
	lines.push(
		'Pour `/lyrics` et `/video`, la référence suit son `playbackManager` local et redirige vers `#/home` sans lecture : ' +
			'la matrice démarre donc une lecture réelle (`POST /Sessions/{id}/Playing`, `PlayNow`) dans le navigateur de la ' +
			'référence et attend que le serveur publie `NowPlayingItem` avant de capturer.'
	);
	lines.push('');
	lines.push('Ce qui est comparé sur les deux clients :');
	lines.push('');
	lines.push(
		'- la présence d’au moins un **titre** (h1/h2/h3 visibles) et un titre commun (sous-chaîne tolérée pour les libellés composés) ;'
	);
	lines.push(
		'- la présence du **contenu principal** (`main`, `#main-content`, `[role=main]`, `#indexPage`, `.page`) ;'
	);
	lines.push('- la présence d’**actions** (boutons/liens visibles), pas leur nombre ;');
	lines.push('- l’absence d’**écran blanc** (texte visible < 20 caractères sans image) ;');
	lines.push(
		'- l’absence d’**erreur console**, d’erreur de page ou de requête échouée, hors bruit d’environnement déclaré ' +
			'(SDK Cast bloqué, favicon, `ERR_CONNECTION_REFUSED` vers le `PublishedServerUrl` du conteneur) ;'
	);
	lines.push(
		'- l’absence de placeholder explicite côté Sveltefin (`route-placeholder`, conteneur admin générique).'
	);
	lines.push('');
	lines.push(
		'Ce qui n’est **pas** comparé : le texte exact (sauf au moins un titre commun), le nombre d’éléments, la mise en page, ' +
			'le pixel, les données dynamiques et l’ordre des appels API (le gate API et le harnais `login`/`home` couvrent la trace). ' +
			'Les états `vide` sont induits en vidant les réponses `/UserViews`, `/Items`, `Resume` et `NextUp` : ils vérifient ' +
			'qu’un état vide s’affiche sans planter, pas que la phrase soit identique.'
	);
	lines.push('');
	lines.push(
		'Un état `vide` est joué sur les écrans de contenu (accueil, grilles, listes, recherche, activité, appareils, ' +
			'bibliothèques, journaux, plugins, tâches, utilisateurs) ; les routes d’un élément précis (détails, lecture, édition) ' +
			'n’ont pas d’état vide pertinent.'
	);
	lines.push('');

	lines.push('## Limites');
	lines.push('');
	lines.push(
		'- Live TV : le serveur est provisionné avec un tuner M3U et un guide XMLTV (`qa/lib/livetv.mjs`) ; ' +
			'les 5 routes Live TV sont jouées et comparées comme les autres.'
	);
	lines.push(
		'- Lecture : `/lyrics` et `/video` suivent le `playbackManager` local de la référence ; la matrice y démarre ' +
			'une lecture réelle (`POST /Sessions/{id}/Playing`) avant la capture, donc elles sont jouées.'
	);
	lines.push(
		'- Wizard : seules les étapes du wizard sont séquentielles. Sur serveur froid, `/wizard/start` est comparable ; ' +
			'les étapes suivantes sont gardées par Sveltefin (redirection vers `#/wizard/start`) et non jouées comme URLs autonomes.'
	);
	lines.push(
		'- Routes publiques : le client de référence est servi par la même origine que le serveur, qui est auto-découvert ; ' +
			'`/addserver`, `/selectserver`, `/forgotpassword` et `/forgotpasswordpin` passent derrière sa garde de session. ' +
			'`/login` est joué et passe.'
	);
	lines.push(
		'- `/configurationpage` dépend d’une page de configuration de plugin exposée par le serveur ; aucune ne l’est dans les fixtures, ' +
			'donc non-jouable.'
	);
	lines.push(
		'- Un seul viewport (1440×900) pour tenir le temps de run ; le harnais `login`/`home` couvre mobile et desktop.'
	);
	lines.push('');

	lines.push('## Vérification');
	lines.push('');
	lines.push('```sh');
	lines.push('node scripts/routes-report.mjs --check');
	lines.push('node qa/parity/routes.mjs --host thomo@10.50.20.12 --group public');
	lines.push('node qa/parity/routes.mjs --host thomo@10.50.20.12 --group user');
	lines.push('node qa/parity/routes.mjs --host thomo@10.50.20.12 --group admin');
	lines.push('```');
	lines.push('');
	return `${lines.join('\n')}\n`;
}

const manifest = readJson(ROUTES_PATH);
const results = readJson(RESULTS_PATH);
if (!Array.isArray(manifest)) fail('parity/routes.json doit être un tableau');
validate(manifest, results);

const compareIndex = process.argv.indexOf('--compare-results');
if (compareIndex !== -1) {
	const freshPath = process.argv[compareIndex + 1];
	if (!freshPath) fail('--compare-results attend un chemin');
	const fresh = readJson(resolve(freshPath));
	validate(manifest, fresh);
	compareResults(results, fresh);
}

const report = render(manifest, results);
const check = process.argv.includes('--check');

if (check) {
	if (!existsSync(REPORT_PATH))
		fail('parity/routes-report.md absent — lance `node scripts/routes-report.mjs`');
	const current = readFileSync(REPORT_PATH, 'utf8');
	if (current !== report) {
		fail(
			'parity/routes-report.md périmé — relance `node scripts/routes-report.mjs` et commit le diff ' +
				'(un résultat non régénéré ou une route manquante fait échouer la CI)'
		);
	}
	console.log(`routes-report: OK (${manifest.length} routes couvertes, rapport à jour)`);
} else {
	writeFileSync(REPORT_PATH, report, 'utf8');
	const totals = manifest.reduce(
		(acc, entry) => {
			const states = results.results.filter((result) => result.route === entry.path);
			acc[routeStatus(states)] += 1;
			return acc;
		},
		{ pass: 0, divergence: 0, 'non-jouable': 0 }
	);
	console.log(
		`routes-report: écrit ${REPORT_PATH} — ${totals.pass} pass, ${totals.divergence} divergence, ` +
			`${totals['non-jouable']} non-jouable sur ${manifest.length} routes`
	);
}
