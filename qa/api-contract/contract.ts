// API contract runner — 116 entries from parity/api.json, one real server.
//
//   API_CONTRACT_BASE_URL=http://127.0.0.1:PORT \
//   API_CONTRACT_IDS=qa/ids.json \
//   bun qa/api-contract/contract.ts
//
// The orchestrator (`run.mjs`) starts the disposable Jellyfin, provisions it,
// opens the tunnel and exports the variables. This file never mocks: it talks
// to the real server through `observe.mjs`, which only records requests.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createJellyfinApiClient } from '../../src/lib/api/index.js';
import { createObservingProxy } from './observe.mjs';
import { createScenarioContext, type ContractIds } from './lib.js';
import { extensionScenarios, probes, runnerProbes, runners } from './scenarios.js';

interface CatalogEntry {
	readonly member: string;
	readonly status: 'exercised' | 'local' | 'not-exercisable';
	readonly title: string;
	readonly endpoint?: string;
	readonly reason?: string;
}

const BASE_URL = process.env.API_CONTRACT_BASE_URL;
const IDS_PATH = process.env.API_CONTRACT_IDS;
const RESULTS_PATH = resolve(process.env.API_CONTRACT_RESULTS ?? 'qa/api-contract/results.json');
const ONLY = process.env.API_CONTRACT_ONLY;
const CATALOG_PATH = resolve('parity/api-catalog.json');

if (!BASE_URL) {
	console.error('API_CONTRACT_BASE_URL manquant (lance qa/api-contract/run.mjs).');
	process.exit(2);
}
if (!IDS_PATH) {
	console.error('API_CONTRACT_IDS manquant (lance qa/api-contract/run.mjs).');
	process.exit(2);
}

const ids = JSON.parse(readFileSync(IDS_PATH, 'utf8')) as ContractIds;
const catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8')) as CatalogEntry[];

const proxy = createObservingProxy(BASE_URL);
const proxyOrigin = await proxy.listen();
const client = createJellyfinApiClient({
	baseUrl: proxyOrigin,
	deviceInfo: { id: 'sveltefin-api-contract', name: 'Sveltefin API contract' },
	clientInfo: { name: 'sveltefin-web', version: '0.0.0' },
	retry: { maxRetries: 0 }
});

const context = createScenarioContext({
	client,
	ids,
	proxyOrigin,
	take: () => proxy.take(),
	reset: () => proxy.reset()
});

let ok = 0;
let failed = 0;
let skipped = 0;
let extensions = 0;
const results: Array<Record<string, unknown>> = [];

async function authenticate(): Promise<void> {
	const admin = ids.credentials?.admin;
	if (!admin) throw new Error('ids.json sans credentials.admin');
	proxy.reset();
	await client.authenticate(admin.username, admin.password);
	proxy.take();
}

function line(status: string, index: number, member: string, detail: string): void {
	console.log(`${status} ${String(index).padStart(3, '0')} ${member.padEnd(30)} ${detail}`);
}

await authenticate();

// Re-measure every justification before reporting a skip.
for (const [name, probe] of Object.entries(probes)) {
	proxy.reset();
	try {
		await probe(context);
		console.log(`probe ok  ${name}`);
	} catch (error) {
		console.error(`probe KO  ${name} — ${error instanceof Error ? error.message : error}`);
		process.exitCode = 1;
	}
}
proxy.reset();

let index = 0;
for (const entry of catalog) {
	index += 1;
	if (ONLY && entry.member !== ONLY) continue;

	const runner = runners[entry.member];
	if (entry.status === 'not-exercisable') {
		if (!runnerProbes[entry.member]) {
			failed += 1;
			const reason = 'non-exerçable sans sonde de justification';
			line('not ok', index, entry.member, reason);
			results.push({ member: entry.member, status: 'failed', reason });
			continue;
		}
		skipped += 1;
		line('skip', index, entry.member, `not-exercisable — ${entry.reason ?? 'sans raison'}`);
		results.push({ member: entry.member, status: 'not-exercisable', reason: entry.reason });
		continue;
	}

	if (!runner) {
		failed += 1;
		const reason = `aucun scénario pour un statut ${entry.status}`;
		line('not ok', index, entry.member, reason);
		results.push({ member: entry.member, status: 'failed', reason });
		continue;
	}

	proxy.reset();
	// Some scenarios deliberately inspect the mutation they made; a fresh
	// counter per scenario keeps request assertions unambiguous.
	context.reset();
	try {
		await runner(context);
		ok += 1;
		line('ok', index, entry.member, `${entry.status} — ${entry.title}`);
		results.push({ member: entry.member, status: entry.status, title: entry.title });
	} catch (error) {
		failed += 1;
		const message = error instanceof Error ? error.message : String(error);
		line('not ok', index, entry.member, message);
		results.push({ member: entry.member, status: 'failed', reason: message });
	}
}

// Additive extensions live outside `parity/api.json` (so outside the catalogue
// loop) but are still proven against the same disposable server. They are
// reported apart from the 116 reference entries, never folded into the ratio.
for (const scenario of extensionScenarios) {
	if (ONLY && scenario.name !== ONLY) continue;
	index += 1;
	proxy.reset();
	context.reset();
	try {
		await scenario.run(context);
		extensions += 1;
		line('ok', index, scenario.name, 'extension — hors parité');
		results.push({ member: scenario.name, status: 'extension' });
	} catch (error) {
		failed += 1;
		const message = error instanceof Error ? error.message : String(error);
		line('not ok', index, scenario.name, message);
		results.push({ member: scenario.name, status: 'failed', reason: message });
	}
}

writeFileSync(
	RESULTS_PATH,
	`${JSON.stringify({ baseUrl: BASE_URL, ok, extensions, failed, skipped, results }, null, 2)}\n`,
	'utf8'
);

await proxy.close();

console.log(
	`\napi-contract: ${ok} passés, ${extensions} extension(s), ${failed} échecs, ${skipped} non-exerçables`
);
if (failed > 0) process.exit(1);
