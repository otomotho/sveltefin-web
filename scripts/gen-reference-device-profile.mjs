#!/usr/bin/env node
// Génère tests/fixtures/playback/reference-device-profile.json à partir du
// builder réel de jellyfin-web (commit épinglé), pas d'une recopie manuelle.
//
// Usage :
//   git clone https://github.com/jellyfin/jellyfin-web.git .cache/jellyfin-web
//   git -C .cache/jellyfin-web checkout <REFERENCE.commit>
//   node scripts/gen-reference-device-profile.mjs
//
// Le script :
//   1. vérifie que .cache/jellyfin-web est au commit épinglé ;
//   2. importe src/scripts/browserDeviceProfile.js en remplaçant ses trois
//      imports d'application (browser, appSettings, userSettings) par des
//      globales — ces modules tirent toute la SPA (SDK, hooks, React) ;
//   3. déclare les mêmes capacités que tests/fixtures/playback/capabilities.ts ;
//   4. écrit le JSON formaté par Prettier, identique au fichier versionné.
//
// Toute divergence (commit, import introuvable) échoue avec la commande exacte
// à lancer : un futur lecteur peut reproduire la preuve.

import { execFileSync } from 'node:child_process';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import prettier from 'prettier';

import { REFERENCE } from './parity-inventory.mjs';
import { DEFAULT_PROFILE_SETTINGS } from '../src/lib/playback/device-profile.ts';
import {
	createReferenceCapabilities,
	REFERENCE_PLATFORM,
	REFERENCE_PROFILE_OPTIONS
} from '../tests/fixtures/playback/capabilities.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..');
const REFERENCE_DIR = join(REPO_ROOT, '.cache', 'jellyfin-web');
const BUILDER_PATH = join(REFERENCE_DIR, 'src', 'scripts', 'browserDeviceProfile.js');
const OUTPUT_PATH = join(
	REPO_ROOT,
	'tests',
	'fixtures',
	'playback',
	'reference-device-profile.json'
);

/** Imports du builder à neutraliser (ils embarquent toute l'application). */
const IMPORT_STUBS = [
	[
		"import browser from './browser';",
		'const browser = globalThis.__sveltefinReferenceBrowser;'
	],
	[
		"import appSettings from './settings/appSettings';",
		'const appSettings = globalThis.__sveltefinReferenceAppSettings;'
	],
	[
		"import * as userSettings from './settings/userSettings';",
		'const userSettings = globalThis.__sveltefinReferenceUserSettings;'
	]
];

function fail(message) {
	console.error(`gen-reference-device-profile: ${message}`);
	process.exitCode = 1;
}

function assertReferenceCheckout() {
	if (!existsSync(REFERENCE_DIR)) {
		fail(
			`référence absente : ${REFERENCE_DIR}\n` +
				'Cloner puis épingler le commit, puis relancer :\n' +
				'  git clone https://github.com/jellyfin/jellyfin-web.git .cache/jellyfin-web\n' +
				`  git -C .cache/jellyfin-web checkout ${REFERENCE.commit}`
		);
		return false;
	}

	if (!existsSync(BUILDER_PATH)) {
		fail(
			`builder introuvable : ${BUILDER_PATH}\n` +
				'Le clone ne correspond pas à la référence attendue ; le remettre au commit épinglé :\n' +
				`  git -C .cache/jellyfin-web checkout ${REFERENCE.commit}`
		);
		return false;
	}

	let head;
	try {
		head = execFileSync('git', ['-C', REFERENCE_DIR, 'rev-parse', 'HEAD'], {
			encoding: 'utf8'
		}).trim();
	} catch {
		fail(
			`impossible de lire le commit de ${REFERENCE_DIR} (dépôt git invalide).\n` +
				`  git -C .cache/jellyfin-web checkout ${REFERENCE.commit}`
		);
		return false;
	}

	if (head !== REFERENCE.commit) {
		fail(
			`commit de référence inattendu : ${head}\n` +
				`attendu : ${REFERENCE.commit} (${REFERENCE.shortCommit})\n` +
				'  git -C .cache/jellyfin-web checkout ' +
				REFERENCE.commit
		);
		return false;
	}

	return true;
}

/**
 * Copie le builder dans un module temporaire dont les imports applicatifs
 * pointent vers les globales. Échoue si la structure de la référence change :
 * mieux vaut un message explicite qu'un profil silencieusement faux.
 */
function buildInstrumentedModule() {
	const source = readFileSync(BUILDER_PATH, 'utf8');
	let transformed = source;

	for (const [from, to] of IMPORT_STUBS) {
		if (!transformed.includes(from)) {
			fail(
				`import introuvable dans ${BUILDER_PATH} :\n  ${from}\n` +
					'La référence a changé : adapter scripts/gen-reference-device-profile.mjs.'
			);
			return null;
		}
		transformed = transformed.replace(from, to);
	}

	const directory = mkdtempSync(join(tmpdir(), 'sveltefin-ref-profile-'));
	const file = join(directory, 'browserDeviceProfile.mjs');
	writeFileSync(file, transformed, 'utf8');

	return { directory, file };
}

/** Déclare les capacités de tests/fixtures/playback/capabilities.ts. */
function declareCapabilities() {
	GlobalRegistrator.register();

	const capabilities = createReferenceCapabilities();
	HTMLMediaElement.prototype.canPlayType = function canPlayType(type) {
		return capabilities.canPlayType(type);
	};
	Object.defineProperty(HTMLMediaElement.prototype, 'textTracks', {
		get: () => []
	});

	window.MediaSource = class MediaSource {};
	window.AudioContext = class AudioContext {
		constructor() {
			this.destination = { maxChannelCount: 2 };
		}
	};

	const settings = DEFAULT_PROFILE_SETTINGS;

	globalThis.__sveltefinReferenceBrowser = REFERENCE_PLATFORM;
	globalThis.__sveltefinReferenceAppSettings = {
		enableDts: () => settings.enableDts,
		enableTrueHd: () => settings.enableTrueHd,
		alwaysRemuxFlac: () => settings.alwaysRemuxFlac,
		alwaysRemuxMp3: () => settings.alwaysRemuxMp3,
		disableVbrAudio: () => settings.disableVbrAudio,
		enableHi10p: () => settings.enableHi10p,
		get: (key) => {
			if (key === 'subtitleburnin') return settings.subtitleBurnIn;
			if (key === 'subtitlerenderpgs') return settings.renderPgsSubtitles ? 'true' : undefined;
			return undefined;
		}
	};
	globalThis.__sveltefinReferenceUserSettings = {
		allowedAudioChannels: () => String(settings.allowedAudioChannels),
		preferFmp4HlsContainer: () =>
			settings.preferFmp4Hls ??
			Boolean(
				REFERENCE_PLATFORM.safari ||
					REFERENCE_PLATFORM.firefox ||
					REFERENCE_PLATFORM.chrome ||
					REFERENCE_PLATFORM.edgeChromium
			),
		limitSegmentLength: () => settings.limitSegmentLength
	};
}

async function main() {
	if (!assertReferenceCheckout()) return;

	const module = buildInstrumentedModule();
	if (!module) return;

	try {
		declareCapabilities();

		const { default: buildDeviceProfile } = await import(
			pathToFileURL(module.file).href
		);
		const profile = buildDeviceProfile(REFERENCE_PROFILE_OPTIONS);

		const config = await prettier.resolveConfig(OUTPUT_PATH);
		const formatted = await prettier.format(JSON.stringify(profile), {
			...config,
			parser: 'json',
			filepath: OUTPUT_PATH
		});

		writeFileSync(OUTPUT_PATH, formatted, 'utf8');
		console.log(
			`reference-device-profile.json écrit (${REFERENCE.repository}@${REFERENCE.shortCommit})`
		);
	} finally {
		rmSync(module.directory, { recursive: true, force: true });
		await GlobalRegistrator.unregister();
	}
}

main().catch((error) => {
	fail(error instanceof Error ? error.stack ?? error.message : String(error));
});
