#!/usr/bin/env node
/**
 * Extrait la configuration hls.js de `jellyfin-web@6d967b1` vers une fixture
 * versionnée, pour que les tests comparent des valeurs mesurées à la source et
 * non des constantes recopiées à la main.
 *
 * Usage :
 *   node scripts/gen-reference-hls-config.mjs [chemin-du-clone-jellyfin-web]
 *
 * Le clone est attendu dans `.cache/jellyfin-web` par défaut (ignoré par git).
 * La fixture produite est `tests/fixtures/playback/hls-reference.json` : elle
 * contient chaque valeur avec le fichier et la ligne exacts qui la portent.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REFERENCE_ROOT = resolve(process.argv[2] ?? join(ROOT, '.cache/jellyfin-web'));
const PLUGIN = 'src/plugins/htmlVideoPlayer/plugin.js';
const HELPER = 'src/components/htmlMediaHelper.js';
const OUTPUT = join(ROOT, 'tests/fixtures/playback/hls-reference.json');

function read(relative) {
	const path = join(REFERENCE_ROOT, relative);
	if (!existsSync(path)) {
		throw new Error(`fichier de référence absent : ${path}`);
	}
	return readFileSync(path, 'utf8');
}

function revision() {
	try {
		return execFileSync('git', ['-C', REFERENCE_ROOT, 'rev-parse', '--short', 'HEAD'], {
			encoding: 'utf8'
		}).trim();
	} catch {
		throw new Error(`révision introuvable dans ${REFERENCE_ROOT}`);
	}
}

/** Retourne la valeur capturée et le numéro de ligne (1-based). */
function capture(file, relative, pattern, label) {
	const lines = file.split('\n');
	for (let index = 0; index < lines.length; index += 1) {
		const match = pattern.exec(lines[index]);
		if (match) {
			return { value: match[1], line: index + 1, file: relative, label };
		}
	}
	throw new Error(`motif introuvable (${label}) dans ${relative}`);
}

function number(entry) {
	return { ...entry, value: Number(entry.value) };
}

function boolean(entry) {
	return { ...entry, value: entry.value === 'true' };
}

function serialized(entry) {
	return { ...entry, value: entry.value === 'Infinity' ? 'Infinity' : entry.value };
}

const plugin = read(PLUGIN);
const helper = read(HELPER);

const fixture = {
	$comment:
		'Généré par scripts/gen-reference-hls-config.mjs depuis jellyfin-web. Ne pas éditer à la main.',
	source: {
		repository: 'jellyfin/jellyfin-web',
		revision: revision(),
		files: { plugin: PLUGIN, helper: HELPER }
	},
	defaults: {
		lowLatencyMode: boolean(
			capture(
				plugin,
				PLUGIN,
				/hls\.DefaultConfig\.lowLatencyMode\s*=\s*(true|false)/,
				'hls.DefaultConfig.lowLatencyMode'
			)
		),
		backBufferLength: serialized(
			capture(
				plugin,
				PLUGIN,
				/hls\.DefaultConfig\.backBufferLength\s*=\s*([^;]+);/,
				'hls.DefaultConfig.backBufferLength'
			)
		),
		liveBackBufferLength: number(
			capture(
				plugin,
				PLUGIN,
				/hls\.DefaultConfig\.liveBackBufferLength\s*=\s*(\d+)/,
				'hls.DefaultConfig.liveBackBufferLength'
			)
		)
	},
	buffer: {
		maxBufferLength: number(
			capture(plugin, PLUGIN, /let maxBufferLength\s*=\s*(\d+);/, 'maxBufferLength initial')
		),
		highBitrateMaxBufferLength: number(
			capture(plugin, PLUGIN, /maxBufferLength\s*=\s*(6);/, 'maxBufferLength haut débit')
		),
		highBitrateThreshold: number(
			capture(
				plugin,
				PLUGIN,
				/getMaxStreamingBitrate\(this\)\s*>=\s*(\d+)/,
				'seuil haut débit'
			)
		)
	},
	manifestLoadingTimeOut: number(
		capture(plugin, PLUGIN, /manifestLoadingTimeOut:\s*(\d+)/, 'manifestLoadingTimeOut')
	),
	videoPreference: {
		preferHDR: boolean(
			capture(plugin, PLUGIN, /videoPreference:\s*\{\s*preferHDR:\s*(true|false)/, 'videoPreference')
		)
	},
	recovery: {
		// `recoverMediaError` puis `swapAudioCodec + recoverMediaError` à 3 s d'intervalle.
		windowMs: number(
			capture(
				helper,
				HELPER,
				/\(now\s*-\s*recoverDecodingErrorDate\)\s*>\s*(\d+)/,
				'fenêtre de reprise média'
			)
		)
	},
	startPosition: {
		// `startPosition: options.playerStartPositionTicks / 10000000`
		divisor: number(
			capture(
				plugin,
				PLUGIN,
				/startPosition:\s*options\.playerStartPositionTicks\s*\/\s*(\d+)/,
				'diviseur startPosition'
			)
		)
	}
};

writeFileSync(OUTPUT, `${JSON.stringify(fixture, null, '\t')}\n`);
console.log(`fixture écrite : ${OUTPUT}`);
