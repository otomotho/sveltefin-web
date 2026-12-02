import { describe, expect, it, mock } from 'bun:test';

import {
	reportClientError,
	sanitizeClientError
} from '../../src/hooks.client';

interface LoggedCall {
	label: unknown;
	payload: unknown;
}

function sensitiveError(): Error {
	return Object.assign(new Error('render failed'), {
		token: 'SECRET-TOKEN',
		request: { headers: { Authorization: 'Bearer SECRET-TOKEN' }, body: 'SECRET-BODY' },
		config: { headers: { Authorization: 'Bearer SECRET-TOKEN' } }
	});
}

function capture(): { logger: { error: (...args: unknown[]) => void }; calls: LoggedCall[] } {
	const calls: LoggedCall[] = [];
	const logger = {
		error: mock((label: unknown, payload: unknown) => {
			calls.push({ label, payload });
		})
	};

	return { logger, calls };
}

describe('hooks.client — diagnostics assainis', () => {
	it('ne journalise que name, message et stack', () => {
		const { logger, calls } = capture();

		reportClientError(sensitiveError(), logger, true);

		expect(calls).toHaveLength(1);
		expect(calls[0].label).toBe('[client]');
		expect(Object.keys(calls[0].payload as object).sort()).toEqual([
			'message',
			'name',
			'stack'
		]);
	});

	it('ne laisse fuiter ni jeton, ni en-tête, ni corps de requête', () => {
		const { logger, calls } = capture();

		reportClientError(sensitiveError(), logger, true);

		const serialized = JSON.stringify(calls);
		expect(serialized).not.toContain('SECRET-TOKEN');
		expect(serialized).not.toContain('SECRET-BODY');
		expect(serialized).not.toContain('Authorization');
		expect(serialized).not.toContain('request');
	});

	it('ne journalise rien en production', () => {
		const { logger, calls } = capture();

		reportClientError(sensitiveError(), logger, false);

		expect(calls).toHaveLength(0);
	});

	it('traite une valeur non-Error sans exposer sa structure', () => {
		const { logger, calls } = capture();

		reportClientError({ token: 'SECRET-TOKEN', body: 'SECRET-BODY' }, logger, true);

		expect(calls).toHaveLength(1);
		expect(calls[0].payload).toEqual({
			name: 'Error',
			message: 'Unknown client error',
			stack: undefined
		});
		expect(JSON.stringify(calls)).not.toContain('SECRET');
	});

	it('réduit une Error sans modifier ses propriétés d’origine', () => {
		const error = sensitiveError();
		const sanitized = sanitizeClientError(error);

		expect(sanitized.name).toBe('Error');
		expect(sanitized.message).toBe('render failed');
		expect(sanitized.stack).toContain('Error: render failed');
		expect((error as Error & { token?: string }).token).toBe('SECRET-TOKEN');
	});
});
