import { defineConfig } from '@playwright/test';

import base from './playwright.config';

/**
 * Budgets de performance (issue #75).
 *
 * Même serveur statique et même build que la suite e2e : on ne mesure que le
 * code livré, jamais le serveur de dev. Les specs sont séparées pour que le
 * budget de temps (premier écran, frames) ne ralentisse pas la suite e2e.
 */
export default defineConfig({
	...base,
	testDir: './tests/perf',
	testMatch: '**/*.perf.ts',
	// Pas de retry : un budget qui échoue doit être reproductible, pas masqué.
	retries: 0,
	workers: 1,
	reporter: [['list']]
});
