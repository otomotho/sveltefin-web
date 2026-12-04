// Shared helpers for the API contract suite.
//
// The suite talks to the real disposable Jellyfin through `observe.mjs`. A
// scenario must assert both sides of the contract:
//   1. what our client sent (method, path, query, body) — recorded by the proxy;
//   2. what the server returned (discriminating DTO fields), via our client.

import assert from 'node:assert/strict';
import type { JellyfinApiClient } from '../../src/lib/api/index.js';

export interface FixtureItem {
	readonly id: string;
	readonly name: string;
	readonly type?: string;
	readonly path?: string;
	readonly runtimeTicks?: number | null;
}

export interface ContractIds {
	readonly server: { readonly id: string; readonly name: string; readonly version: string };
	readonly credentials: {
		readonly admin: { readonly username: string; readonly password: string };
		readonly user: { readonly username: string; readonly password: string };
		readonly child: { readonly username: string; readonly password: string };
	};
	readonly users: Readonly<
		Record<string, { readonly id: string; readonly name: string; readonly password: string }>
	>;
	readonly libraries: Readonly<Record<string, { readonly id: string; readonly name?: string }>>;
	readonly items: {
		readonly movies: { readonly hdr4k: FixtureItem; readonly h264_1080p: FixtureItem };
		readonly series: { readonly id: string; readonly seasons: ReadonlyArray<{ readonly id: string }> };
		readonly album: { readonly id: string; readonly tracks: ReadonlyArray<{ readonly id: string }> };
		readonly episodes: Readonly<Record<string, FixtureItem | null>>;
		readonly book: FixtureItem;
		readonly photo: FixtureItem;
	};
}

export interface RecordedRequest {
	readonly method: string;
	readonly path: string;
	readonly query: Readonly<Record<string, string | string[]>>;
	readonly headers: Readonly<Record<string, string | string[] | undefined>>;
	readonly body: unknown;
	readonly status: number | null;
	readonly responseType: string | null;
	readonly responseBody: unknown;
}

export interface RequestExpectation {
	readonly method: 'GET' | 'POST' | 'DELETE' | 'PUT';
	readonly path: string | RegExp;
	readonly query?: Readonly<Record<string, unknown>>;
	/** Partial deep match on the JSON body, a regexp on the serialized body, or a predicate. */
	readonly body?: unknown | RegExp | ((body: unknown) => void);
}

export interface ScenarioContext {
	readonly client: JellyfinApiClient;
	readonly ids: ContractIds;
	readonly proxyOrigin: string;
	/** Requests sent since the last call/reset. */
	take(): RecordedRequest[];
	reset(): void;
	/** Runs one client call and asserts its request shape. */
	call<T>(
		fn: (client: JellyfinApiClient) => Promise<T>,
		expected: RequestExpectation | readonly RequestExpectation[]
	): Promise<{ result: T; requests: RecordedRequest[] }>;
	/** Asserts zero HTTP request happened (local-only scenarios). */
	expectNoRequest(fn: () => Promise<unknown> | unknown): Promise<void>;
}

function pathMatches(path: string, expected: string | RegExp): boolean {
	return typeof expected === 'string' ? path === expected : expected.test(path);
}

function sameValue(actual: unknown, expected: unknown): boolean {
	if (expected instanceof RegExp) return expected.test(String(actual));
	if (Array.isArray(actual) && !Array.isArray(expected)) {
		return actual.length === 1 && sameValue(actual[0], expected);
	}
	if (Array.isArray(expected)) {
		const list = Array.isArray(actual) ? actual : actual === undefined ? [] : [actual];
		return (
			list.length === expected.length && expected.every((value, index) => sameValue(list[index], value))
		);
	}
	if (expected && typeof expected === 'object') return subset(actual, expected);
	if (typeof expected === 'number') return Number(actual) === expected;
	if (typeof expected === 'boolean') return String(actual) === String(expected);
	return actual === expected;
}

function subset(actual: unknown, expected: unknown): boolean {
	if (expected === undefined) return true;
	if (expected instanceof RegExp) return expected.test(JSON.stringify(actual));
	if (typeof expected === 'function') {
		(expected as (value: unknown) => void)(actual);
		return true;
	}
	if (Array.isArray(expected)) return sameValue(actual, expected);
	if (expected && typeof expected === 'object') {
		if (!actual || typeof actual !== 'object') return false;
		return Object.entries(expected as Record<string, unknown>).every(([key, value]) =>
			subset((actual as Record<string, unknown>)[key], value)
		);
	}
	if (typeof expected === 'number') return Number(actual) === expected;
	return actual === expected;
}

function describe(requests: readonly RecordedRequest[]): string {
	return requests.map((request) => `${request.method} ${request.path}`).join(', ') || '(aucune requête)';
}

/** Finds and validates one recorded request against the expected shape. */
export function expectRequest(
	requests: readonly RecordedRequest[],
	expected: RequestExpectation
): RecordedRequest {
	const matches = requests.filter(
		(request) => request.method === expected.method && pathMatches(request.path, expected.path)
	);
	assert.ok(
		matches.length > 0,
		`requête attendue ${expected.method} ${String(expected.path)} absente ; vu : ${describe(requests)}`
	);

	for (const request of matches) {
		if (expected.query) {
			for (const [key, value] of Object.entries(expected.query)) {
				assert.ok(
					sameValue(request.query[key], value),
					`query ${key} attendu ${JSON.stringify(value)}, reçu ${JSON.stringify(request.query[key])}`
				);
			}
		}
		if (expected.body !== undefined) {
			if (expected.body instanceof RegExp) {
				assert.match(JSON.stringify(request.body), expected.body);
			} else if (typeof expected.body === 'function') {
				(expected.body as (body: unknown) => void)(request.body);
			} else {
				assert.ok(
					subset(request.body, expected.body),
					`corps attendu ${JSON.stringify(expected.body)}, reçu ${JSON.stringify(request.body)}`
				);
			}
		}
		assert.ok(
			request.status !== null && request.status >= 200 && request.status < 300,
			`statut HTTP ${request.status} pour ${request.method} ${request.path}`
		);
	}

	return matches[0];
}

export function createScenarioContext(options: {
	client: JellyfinApiClient;
	ids: ContractIds;
	proxyOrigin: string;
	take: () => RecordedRequest[];
	reset: () => void;
}): ScenarioContext {
	return {
		client: options.client,
		ids: options.ids,
		proxyOrigin: options.proxyOrigin,
		take: options.take,
		reset: options.reset,
		async call(fn, expected) {
			options.reset();
			const result = await fn(options.client);
			const requests = options.take();
			const expectations = Array.isArray(expected) ? expected : [expected];
			for (const expectation of expectations) expectRequest(requests, expectation);
			return { result, requests };
		},
		async expectNoRequest(fn) {
			options.reset();
			await fn();
			const requests = options.take();
			assert.equal(requests.length, 0, `requête inattendue : ${describe(requests)}`);
		}
	};
}

/** Header lookup tolerant to string[] values. */
export function header(request: RecordedRequest, name: string): string | undefined {
	const value = request.headers[name.toLowerCase()];
	return Array.isArray(value) ? value[0] : value;
}
