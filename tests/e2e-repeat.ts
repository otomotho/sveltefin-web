#!/usr/bin/env -S node
/**
 * Répète la suite e2e complète N fois et sort un résultat synthétique.
 *
 * Preuve exigée par #139 : 20 exécutions consécutives, parallélisme maximal,
 * zéro `ERR_CONNECTION_REFUSED`. Les logs de chaque run restent dans
 * `.cache/e2e-repeat/` (gitignoré) pour l'inspection.
 *
 * Usage :
 *   node tests/e2e-repeat.ts --runs 20
 *   node tests/e2e-repeat.ts --runs 20 -- --workers=10
 *
 * Les ports 4173/4174 sont partagés par tous les worktrees : le script attend
 * qu'ils soient libres avant chaque run. Une tentative qui échoue uniquement
 * parce qu'un autre checkout les tient n'exécute pas la suite : elle est
 * signalée et retentée, sans compter dans les 20 runs.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'node_modules/@playwright/test/cli.js');
const LOG_DIR = join(ROOT, '.cache', 'e2e-repeat');
const PORTS = [4173, 4174];
const PORT_WAIT_MS = 10 * 60_000;
const MAX_BLOCKED = 10;

interface RunResult {
	run: number;
	exit: number;
	passed: number;
	failed: number;
	skipped: number;
	refused: number;
	portConflict: boolean;
	seconds: number;
	log: string;
}

function parseArgs(argv: readonly string[]): { runs: number; extra: string[] } {
	let runs = 20;
	let extra: string[] = [];

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index]!;
		if (arg === '--') {
			extra = argv.slice(index + 1);
			break;
		}
		if (arg === '--runs') {
			runs = Number(argv[(index += 1)]);
			continue;
		}
		if (arg.startsWith('--runs=')) {
			runs = Number(arg.slice('--runs='.length));
			continue;
		}
		throw new Error(`Argument inconnu : ${arg}`);
	}

	if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs attend un entier >= 1.');
	return { runs, extra };
}

function count(log: string, pattern: RegExp): number {
	return [...log.matchAll(pattern)].length;
}

function first(log: string, pattern: RegExp): number {
	const match = pattern.exec(log);
	return match ? Number(match[1]) : 0;
}

function isPortBusy(port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = connect(port, '127.0.0.1');
		socket.setTimeout(500);
		socket.once('connect', () => {
			socket.destroy();
			resolve(true);
		});
		socket.once('timeout', () => {
			socket.destroy();
			resolve(false);
		});
		socket.once('error', () => resolve(false));
	});
}

async function busyPorts(): Promise<number[]> {
	const busy: number[] = [];
	for (const port of PORTS) if (await isPortBusy(port)) busy.push(port);
	return busy;
}

async function waitForPorts(): Promise<boolean> {
	const deadline = Date.now() + PORT_WAIT_MS;
	let warned = false;

	while (Date.now() < deadline) {
		const busy = await busyPorts();
		if (busy.length === 0) return true;

		if (!warned) {
			console.log(`\n> ports ${busy.join(', ')} tenus par un autre worktree : attente…\n`);
			warned = true;
		}
		await new Promise((resolve) => setTimeout(resolve, 2_000));
	}

	return false;
}

function isPortConflict(log: string): boolean {
	return /Port 417\d is already in use|is already used, make sure|port 417\d déjà utilisé/.test(
		log
	);
}

async function runOnce(run: number, extra: readonly string[]): Promise<RunResult> {
	const started = Date.now();
	const child = spawn(process.execPath, [CLI, 'test', ...extra], {
		cwd: ROOT,
		env: process.env,
		stdio: ['ignore', 'pipe', 'pipe'],
		// Session propre : sur une machine partagée, le teardown d'un autre
		// worktree (kill du groupe de processus) ne doit pas emporter nos
		// serveurs et nos workers au milieu d'un run.
		detached: true
	});

	let log = '';
	child.stdout.on('data', (chunk: Buffer) => {
		log += chunk.toString();
	});
	child.stderr.on('data', (chunk: Buffer) => {
		log += chunk.toString();
	});

	const exit = await new Promise<number>((resolve) =>
		child.on('close', (code) => resolve(code ?? 1))
	);

	const file = join(LOG_DIR, `run-${String(run).padStart(2, '0')}.log`);
	writeFileSync(file, log);

	return {
		run,
		exit,
		passed: first(log, /(\d+) passed/),
		failed: first(log, /(\d+) failed/),
		skipped: first(log, /(\d+) skipped/),
		refused: count(log, /ERR_CONNECTION_REFUSED/g),
		portConflict: isPortConflict(log) && first(log, /(\d+) passed/) === 0,
		seconds: Math.round((Date.now() - started) / 1000),
		log: file
	};
}

const { runs, extra } = parseArgs(process.argv.slice(2));
mkdirSync(LOG_DIR, { recursive: true });

console.log(`# e2e répété ${runs} fois (arguments : ${extra.join(' ') || 'défaut'})\n`);
console.log('| run | exit | passés | échoués | ignorés | refus de connexion | durée |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');

const results: RunResult[] = [];
let blocked = 0;
for (let run = 1; run <= runs;) {
	if (!(await waitForPorts())) {
		console.log('\n> ports toujours occupés, abandon.');
		process.exit(1);
	}

	const result = await runOnce(run, extra);
	const startupAborted = result.passed === 0 && result.failed === 0;
	const blockedByPort = result.portConflict || (startupAborted && (await busyPorts()).length > 0);
	if (blockedByPort) {
		blocked += 1;
		console.log(
			`- run ${run} non exécuté : port tenu par un autre worktree (tentative ${blocked}).`
		);
		if (blocked > MAX_BLOCKED) process.exit(1);
		continue;
	}

	results.push(result);
	console.log(
		`| ${result.run} | ${result.exit} | ${result.passed} | ${result.failed} | ${result.skipped} | ${result.refused} | ${result.seconds}s |`
	);
	run += 1;
}

const totalRefused = results.reduce((total, result) => total + result.refused, 0);
const failedRuns = results.filter((result) => result.exit !== 0);
const totalSeconds = results.reduce((total, result) => total + result.seconds, 0);

console.log(`\n- runs exécutés : ${results.length}`);
console.log(`- runs verts : ${results.length - failedRuns.length}/${results.length}`);
console.log(`- refus de connexion cumulés : ${totalRefused}`);
console.log(
	`- durée cumulée : ${totalSeconds}s (moyenne ${Math.round(totalSeconds / results.length)}s)`
);
if (blocked > 0) console.log(`- tentatives bloquées par un autre worktree : ${blocked}`);

if (failedRuns.length > 0 || totalRefused > 0) process.exit(1);
