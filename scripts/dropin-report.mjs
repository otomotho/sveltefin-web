#!/usr/bin/env node
// Génère `parity/dropin-report.md` depuis `parity/dropin-results.json` (le
// dernier run réel de `qa/dropin/prove.mjs --publish`) et vérifie la couverture
// de la porte.
//
//   node scripts/dropin-report.mjs            # écrit le rapport
//   node scripts/dropin-report.mjs --check    # échoue si le rapport est périmé,
//                                             # si un parcours manque, si un
//                                             # parcours mesuré échoue ou si le
//                                             # nettoyage n'est pas prouvé
//
// `--check` ne dépend ni du réseau ni de Docker : il relit les résultats
// versionnés. Le run réel est `node qa/dropin/prove.mjs --host … --publish`.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS_PATH = join(ROOT, 'parity/dropin-results.json');
const REPORT_PATH = join(ROOT, 'parity/dropin-report.md');

const CLIENTS = { reference: 'référence', sveltefin: 'Sveltefin' };
const JOURNEYS = {
	shell: 'shell + tous les assets référencés',
	login: 'login contre le serveur de l’image',
	session: 'session restaurée après rechargement',
	home: 'accueil peuplé',
	video: 'lecture vidéo directe',
	audio: 'lecture audio',
	routes: '5 routes majeures'
};
const IMAGE_LABELS = { jellyfin: 'Jellyfin', ferrofin: 'Ferrofin' };
const STATUS_LABELS = { pass: '**pass**', fail: '**fail**' };

function fail(message) {
	console.error(`dropin-report: ${message}`);
	process.exit(1);
}

function readJson(path) {
	if (!existsSync(path)) fail(`fichier manquant : ${path}`);
	try {
		return JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		fail(`JSON illisible (${path}) : ${error.message}`);
	}
}

function escapeCell(value) {
	return String(value ?? '')
		.replace(/\|/g, '\\|')
		.replace(/\n+/g, ' ')
		.trim();
}

function validate(results) {
	if (!Array.isArray(results.results)) fail('parity/dropin-results.json doit contenir un tableau results');
	if (!results.images || typeof results.images !== 'object') fail('section images absente');

	const available = Object.entries(results.images).filter(([, image]) => image.available);
	if (available.length === 0) {
		fail(
			'aucune image mesurée : même une indisponibilité doit être justifiée par `manifestInspect` ' +
				'et `unavailableReason` (aucune preuve inventée)'
		);
	}
	for (const [key, image] of Object.entries(results.images)) {
		if (!(key in IMAGE_LABELS)) fail(`image inconnue : ${key}`);
		if (image.available) {
			if (!image.image || !image.webDir) fail(`${key} : image ou dossier web manquant`);
			if (image.manifestInspect !== 'ok') fail(`${key} : docker manifest inspect non prouvé`);
		} else if (!image.unavailableReason || !image.proof) {
			fail(`${key} indisponible sans raison ni preuve (manifest inspect)`);
		}
	}

	const seen = new Set();
	for (const entry of results.results) {
		if (!(entry.image in IMAGE_LABELS)) fail(`résultat pour une image inconnue : ${entry.image}`);
		if (!(entry.client in CLIENTS)) fail(`client inconnu : ${entry.client}`);
		if (!(entry.journey in JOURNEYS)) fail(`parcours inconnu : ${entry.journey}`);
		if (!(entry.status in STATUS_LABELS)) fail(`statut inconnu : ${entry.status}`);
		if (typeof entry.detail !== 'string' || entry.detail.trim() === '')
			fail(`preuve manquante pour ${entry.image}/${entry.client}/${entry.journey}`);
		const key = `${entry.image}\u0000${entry.client}\u0000${entry.journey}`;
		if (seen.has(key)) fail(`résultat dupliqué : ${entry.image}/${entry.client}/${entry.journey}`);
		seen.add(key);
	}

	for (const [key, image] of Object.entries(results.images)) {
		if (!image.available) continue;
		for (const client of Object.keys(CLIENTS)) {
			for (const journey of Object.keys(JOURNEYS)) {
				if (!seen.has(`${key}\u0000${client}\u0000${journey}`)) {
					fail(`${key}/${client}/${journey} absent des résultats`);
				}
			}
		}
	}

	if (!results.cleanup || results.cleanup.clean !== true) {
		fail(`nettoyage non prouvé : ${JSON.stringify(results.cleanup?.details ?? 'section absente')}`);
	}
}

function render(results) {
	const byImage = new Map();
	for (const entry of results.results) {
		const key = `${entry.image}\u0000${entry.client}`;
		const list = byImage.get(key) ?? [];
		list.push(entry);
		byImage.set(key, list);
	}

	const measuredRows = results.results.length;
	const passed = results.results.filter((entry) => entry.status === 'pass').length;
	const images = Object.entries(results.images);

	const lines = [];
	lines.push('# Drop-in — preuve fonctionnelle dans les images');
	lines.push('');
	lines.push(
		'Généré par `node scripts/dropin-report.mjs` depuis `parity/dropin-results.json` ' +
			`(run \`${results.run?.id ?? 'inconnu'}\`) et reproduit par \`node qa/dropin/prove.mjs --publish\`. ` +
			'Ne pas éditer à la main.'
	);
	lines.push('');
	lines.push('## Chiffre réel');
	lines.push('');
	lines.push(
		`- **${passed}/${measuredRows} lignes image × client × parcours passent** ` +
			'(assets sans 404, login réel, session restaurée, accueil peuplé, lecture vidéo, lecture audio, 5 routes, 0 erreur console) ;'
	);
	const unavailable = images.filter(([, image]) => !image.available);
	lines.push(
		`- ${images.length - unavailable.length}/${images.length} images épinglées sont mesurées` +
			(unavailable.length > 0
				? ` ; ${unavailable.map(([key]) => `\`${key}\``).join(', ')} indisponible(s) avec preuve \`docker manifest inspect\`.`
				: ' ; aucune indisponibilité.')
	);
	lines.push(
		"- Le même parcours est joué avec le `/web` d'origine de l'image : la référence passe aussi, " +
			'donc les résultats mesurent le client et pas l’environnement.'
	);
	lines.push(
		`- Nettoyage vérifié : ${results.cleanup.checked.join(', ')} → ${
			results.cleanup.clean ? '0 résidu' : `résidu ${results.cleanup.details.join(' ; ')}`
		}.`
	);
	lines.push('');
	lines.push(
		`Ce n'est pas un « ${measuredRows}/${measuredRows} » abstrait : ${measuredRows} parcours réels ont été exécutés ` +
			'sur les deux clients, dans chaque image, contre le serveur de cette image avec les fixtures média montées.'
	);
	lines.push('');

	lines.push('## Images et versions épinglées');
	lines.push('');
	lines.push('| Image | Référence | Digest | Dossier `/web` remplacé | Version serveur | Statut |');
	lines.push('| --- | --- | --- | --- | --- | --- |');
	for (const [key, image] of images) {
		if (!image.available) {
			lines.push(
				`| ${IMAGE_LABELS[key]} | \`${image.image ?? '—'}\` | — | — | — | **indisponible** : ${escapeCell(image.unavailableReason)} |`
			);
			continue;
		}
		const tag = image.image.split('@')[0];
		const declared = image.declaredWebDir ?? image.webDir;
		const mount =
			declared === image.webDir
				? `\`${image.webDir}\``
				: `\`${declared}\` → monté sur \`${image.webDir}\``;
		lines.push(
			`| ${IMAGE_LABELS[key]} | \`${tag}\` | \`${image.digest ?? '—'}\` | ${mount} | ${image.serverVersion ?? '—'} | **mesurée** |`
		);
	}
	lines.push('');

	lines.push('## Parcours');
	lines.push('');
	lines.push('| Image | Client | Parcours | Statut | Preuve |');
	lines.push('| --- | --- | --- | --- | --- |');
	for (const [key] of images) {
		for (const client of Object.keys(CLIENTS)) {
			const entries = byImage.get(`${key}\u0000${client}`) ?? [];
			const ordered = Object.keys(JOURNEYS)
				.map((journey) => entries.find((entry) => entry.journey === journey))
				.filter(Boolean);
			for (const entry of ordered) {
				lines.push(
					`| ${IMAGE_LABELS[key]} | ${CLIENTS[client]} | ${JOURNEYS[entry.journey]} | ${STATUS_LABELS[entry.status]} | ${escapeCell(entry.detail)} |`
				);
			}
		}
	}
	lines.push('');

	const failures = results.results.filter((entry) => entry.status !== 'pass');
	lines.push('## Parcours en échec');
	lines.push('');
	if (failures.length === 0) lines.push('Aucun.');
	else {
		for (const entry of failures) {
			lines.push(
				`- \`${entry.image}\` / ${CLIENTS[entry.client]} / ${entry.journey} — ${escapeCell(entry.detail)}`
			);
		}
	}
	lines.push('');

	lines.push('## Méthode');
	lines.push('');
	lines.push(
		'`qa/dropin/prove.mjs` démarre l’image épinglée avec la médiathèque de fixtures montée sur `/media`, ' +
			'provisionne le serveur via `qa/provision.mjs` (admin, utilisateur, bibliothèques, scan), puis joue les ' +
			'parcours dans Chromium (Playwright) avec `--autoplay-policy=no-user-gesture-required`. Chaque variante a ' +
			'son contexte navigateur neuf.'
	);
	lines.push('');
	lines.push(
		'- **Variante `référence`** : l’image est lancée sans montage, son `/web` d’origine est servi. ' +
			'Le provisionnement crée la base ; les parcours sont la ligne de base.'
	);
	lines.push(
		'- **Variante `Sveltefin`** : la même image, même configuration serveur réutilisée, avec `build/` monté ' +
			'en lecture seule sur le dossier découvert (`JELLYFIN_WEB_DIR` / `FERROFIN_WEB_DIR`).'
	);
	lines.push(
		'- **Assets** : `index.html` et chaque référence relative (`href`, `src`, `import("./…")`) doivent répondre ' +
			'2xx/3xx, et aucune requête statique de la page ne sort en 4xx/5xx.'
	);
	lines.push(
		'- **Média** : la lecture est prouvée par un flux `/Videos/<id>` ou `/Audio/<id>` en 200/206 **et** un ' +
			'élément média dont `currentTime` avance, pas par un simple HTTP 200.'
	);
	lines.push(
		'- **Erreurs** : zéro erreur console de même origine et zéro exception de page sur chaque parcours ; les ' +
			'requêtes vers un domaine externe sont bloquées et listées (la référence contacte le SDK Cast).'
	);
	lines.push(
		'- **Bruit déclaré, référence seulement** : sous Linux headless, son renderer libass journalise ' +
			'`libass: Failed to load fonctconfig fonts` (fontconfig absent de l’image de test). Le filtre s’applique ' +
			'uniquement au client de référence ; la même erreur côté Sveltefin ferait échouer le parcours.'
	);
	lines.push('');

	const external = results.external ?? {};
	const externalLines = [];
	for (const [key, byClient] of Object.entries(external)) {
		for (const [client, hosts] of Object.entries(byClient ?? {})) {
			if (hosts.length > 0) externalLines.push(`- \`${key}\` / ${CLIENTS[client]} : ${hosts.join(', ')} (bloqué)`);
		}
	}
	lines.push('## Requêtes externes');
	lines.push('');
	if (externalLines.length === 0) lines.push('Aucune.');
	else {
		for (const line of externalLines) lines.push(line);
		lines.push('');
		lines.push(
			'La référence jellyfin-web charge le SDK Google Cast depuis `www.gstatic.com` ; la requête est bloquée ' +
				'par le contexte de test et ne participe à aucun parcours. Le build Sveltefin n’en émet aucune.'
		);
	}
	lines.push('');

	lines.push('## Limites');
	lines.push('');
	lines.push(
		'- Les fixtures média sont synthétiques (`qa/fixtures/make-media.sh`) et montées en lecture seule : le test ' +
			'prouve le chemin de lecture, pas le décodage de chaque codec réel de la médiathèque de production.'
	);
	lines.push(
		'- Ferrofin amorce un compte `admin` sans mot de passe ; le harnais ensemence ' +
			'`FERROFIN_ADMIN_PASSWORD` (documenté par Ferrofin) pour que `qa/provision.mjs` puisse créer le compte QA. ' +
			'Sur une image Ferrofin qui ne lirait pas cette variable, le provisionnement échoue explicitement.'
	);
	lines.push(
		'- Un seul viewport (1440×900). Les parcours mobiles sont couverts par le harnais dual-run (`qa/parity`).'
	);
	lines.push(
		'- Les captures et logs vivent dans `qa/dropin/artifacts/<run>/` (non versionnés) ; le rapport versionne la ' +
			'preuve textuelle (nombre d’assets, positions de lecture, statuts de flux) et le nom du run.'
	);
	lines.push('');

	lines.push('## Vérification');
	lines.push('');
	lines.push('```sh');
	lines.push('node scripts/dropin-report.mjs --check');
	lines.push('node qa/dropin/prove.mjs --host thomo@10.50.20.12 --publish');
	lines.push('qa/dropin/run.sh            # CI : build + contrat HTTP + parcours');
	lines.push('```');
	lines.push('');
	return `${lines.join('\n')}\n`;
}

const results = readJson(RESULTS_PATH);
validate(results);
const report = render(results);

if (process.argv.includes('--check')) {
	if (!existsSync(REPORT_PATH)) fail('parity/dropin-report.md absent — lance `node scripts/dropin-report.mjs`');
	const current = readFileSync(REPORT_PATH, 'utf8');
	if (current !== report) {
		fail(
			'parity/dropin-report.md périmé — relance `node scripts/dropin-report.mjs` et commit le diff ' +
				'(les résultats et le rapport doivent être générés ensemble)'
		);
	}
	const failing = results.results.filter((entry) => entry.status !== 'pass');
	if (failing.length > 0) {
		fail(`${failing.length} parcours en échec dans les résultats versionnés`);
	}
	console.log(`dropin-report: OK (${results.results.length} parcours, rapport à jour, nettoyage prouvé)`);
} else {
	writeFileSync(REPORT_PATH, report, 'utf8');
	console.log(
		`dropin-report: écrit ${REPORT_PATH} — ${results.results.filter((e) => e.status === 'pass').length}/${results.results.length} parcours`
	);
}
