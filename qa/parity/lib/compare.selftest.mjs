// Comparator self-test — run with `node --test qa/parity/lib/compare.selftest.mjs`.
//
// Not named `*.test.*` on purpose: `bun test` runs the app unit suite; this file
// only guards the parity comparator and stays runnable without any dependency.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compareApi, compareDom } from './compare.mjs';

const AUTH = { method: 'POST', path: '/Users/AuthenticateByName' };
const USER = { method: 'GET', path: /^\/Users\/(?:Me|[0-9a-fA-F-]{32,36})$/ };

const scenarioApi = {
	sequence: [
		{ label: 'AuthenticateByName', ...AUTH },
		{ label: 'current user', ...USER }
	],
	ordered: true,
	dedupe: true,
	query: 'ignore',
	status: true
};

const trace = (entries) =>
	entries.map(([method, path, status = 200], index) => ({
		seq: index,
		method,
		path,
		query: {},
		status
	}));

test('les deux clients produisent la même séquence (alias /Users/Me vs /Users/{id})', () => {
	const result = compareApi({
		reference: trace([
			['POST', '/Users/AuthenticateByName'],
			['GET', '/Users/d5d63b2f4d70408d85818e48407867ca'],
			['GET', '/Users/d5d63b2f4d70408d85818e48407867ca']
		]),
		sveltefin: trace([
			['POST', '/Users/AuthenticateByName'],
			['GET', '/Users/Me']
		]),
		api: scenarioApi
	});

	assert.equal(result.status, 'pass');
	assert.deepEqual(result.reference, result.sveltefin);
});

test('un appel manquant fait échouer la comparaison', () => {
	const result = compareApi({
		reference: trace([
			['POST', '/Users/AuthenticateByName'],
			['GET', '/Users/Me']
		]),
		sveltefin: trace([['POST', '/Users/AuthenticateByName']]),
		api: scenarioApi
	});

	assert.equal(result.status, 'fail');
	assert.equal(result.mismatches.length, 1);
	assert.equal(result.mismatches[0].expected, 'GET current user → 200');
	assert.equal(result.mismatches[0].actual, null);
});

test('un statut différent fait échouer la comparaison', () => {
	const result = compareApi({
		reference: trace([['POST', '/Users/AuthenticateByName', 200]]),
		sveltefin: trace([['POST', '/Users/AuthenticateByName', 401]]),
		api: scenarioApi
	});

	assert.equal(result.status, 'fail');
});

test('ordered:false tolère un ordre différent', () => {
	const entriesA = [
		['POST', '/Users/AuthenticateByName'],
		['GET', '/Users/Me']
	];
	const result = compareApi({
		reference: trace(entriesA),
		sveltefin: trace([...entriesA].reverse()),
		api: { ...scenarioApi, ordered: false, dedupe: false }
	});

	assert.equal(result.status, 'pass');
});

test('les masques neutralisent timestamps et identifiants dynamiques', () => {
	const iso = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/g;
	const progress = compareDom({
		reference: { before: { text: 'Démarré 2026-12-02T19:45:00Z' } },
		sveltefin: { before: { text: 'Démarré 2026-12-02T20:01:33Z' } },
		probes: [{ phase: 'before', id: 'text' }],
		masks: [iso]
	});
	assert.equal(progress.status, 'pass');

	const different = compareDom({
		reference: { before: { text: 'Démarré 2026-12-02T19:45:00Z' } },
		sveltefin: { before: { text: 'Échec 2026-12-02T20:01:33Z' } },
		probes: [{ phase: 'before', id: 'text' }],
		masks: [iso]
	});
	assert.equal(different.status, 'fail');
});

test('une sonde absente échoue, jamais un silence', () => {
	const result = compareDom({
		reference: { before: { heading: 'Merci de vous identifier' } },
		sveltefin: { before: { heading: { missing: true, selector: '#login-title' } } },
		probes: [{ phase: 'before', id: 'heading' }]
	});
	assert.equal(result.status, 'fail');
});
