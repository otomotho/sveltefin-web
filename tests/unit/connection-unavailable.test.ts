import { render, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'bun:test';

import ConnectionUnavailable from '#lib/layout/states/ConnectionUnavailable.svelte';
import {
	RETRY_BASE_MS,
	RETRY_MAX_MS,
	retryDelayMs
} from '#lib/layout/states/retry-backoff.js';

describe('backoff de reprise', () => {
	it('double le délai et le plafonne à 30 s', () => {
		expect(retryDelayMs(0)).toBe(RETRY_BASE_MS);
		expect(retryDelayMs(1)).toBe(4_000);
		expect(retryDelayMs(2)).toBe(8_000);
		expect(retryDelayMs(10)).toBe(RETRY_MAX_MS);
	});

	it('tolère un compteur absent ou négatif sans dépasser le plafond', () => {
		expect(retryDelayMs(-3)).toBe(RETRY_BASE_MS);
		expect(retryDelayMs(Number.NaN)).toBe(RETRY_BASE_MS);
	});
});

describe('ConnectionUnavailable — reprise', () => {
	it('relance la session automatiquement après le délai', async () => {
		let retries = 0;
		const view = render(ConnectionUnavailable, {
			props: {
				retryBaseMs: 5,
				onRetry: () => {
					retries += 1;
				}
			}
		});

		await waitFor(() => expect(retries).toBeGreaterThan(0));
		view.unmount();
	});

	it('sans `onRetry`, aucun bouton de reprise ni compte à rebours', () => {
		const view = render(ConnectionUnavailable, { props: {} });

		expect(view.getByRole('heading', { level: 1 })).toHaveTextContent(/serveur indisponible/i);
		expect(view.queryByRole('button', { name: /réessayer/i })).not.toBeInTheDocument();
		expect(view.queryByRole('status')).not.toBeInTheDocument();
	});
});
