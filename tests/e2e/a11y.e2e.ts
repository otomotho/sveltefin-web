import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { collectRules } from '../../qa/visual/container/audit.mjs';
import { A11Y_SCREENS, signInForScreen } from './a11y-screens';

/**
 * Audit axe systématique des écrans principaux (issue #74, M7).
 *
 * Seuil bloquant : **zéro violation critique** par écran. Les violations
 * `serious` sont tolérées uniquement si elles figurent dans le registre
 * ci-dessous avec une justification écrite ; une entrée non utilisée fait
 * échouer le test, pour qu'une excuse périmée ne survive pas à sa correction.
 *
 * Les règles sont limitées à WCAG 2.1 A/AA : `best-practice` contient des
 * recommandations (landmarks, heading-order) qui ne sont pas des critères de
 * conformité et rendraient le seuil arbitraire.
 */
interface KnownSerious {
	readonly id: string;
	readonly reason: string;
}

const KNOWN_SERIOUS: Readonly<Record<string, readonly KnownSerious[]>> = {
	// Aucune exception à ce jour : tout est corrigé ou n'existe pas.
};

interface AuditViolation {
	id: string;
	impact: string | null;
	help: string;
	nodes: Array<{ target: string[] }>;
}

async function audit(page: import('@playwright/test').Page): Promise<AuditViolation[]> {
	await page.evaluate(() => document.fonts.ready);
	const results = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze();

	return results.violations as AuditViolation[];
}

function describeViolation(violation: AuditViolation): string {
	const targets = violation.nodes
		.slice(0, 4)
		.map((node) => node.target.join(' '))
		.join(' | ');
	return `${violation.id} [${violation.impact ?? 'n/a'}] ${violation.help} → ${targets}`;
}

for (const screen of A11Y_SCREENS) {
	test(`axe — ${screen.title} (${screen.id}) sans violation critique`, async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });

		if (screen.id !== 'login') await signInForScreen(page, screen);

		await page.goto(`/web/${screen.path}`);
		await screen.ready(page);

		const violations = await audit(page);
		const critical = violations.filter((violation) => violation.impact === 'critical');
		expect(critical.map(describeViolation), 'violations critiques').toEqual([]);

		const serious = violations.filter((violation) => violation.impact === 'serious');
		const allowed = KNOWN_SERIOUS[screen.id] ?? [];
		const unexplained = serious.filter(
			(violation) => !allowed.some((entry) => entry.id === violation.id)
		);
		const used = new Set(serious.map((violation) => violation.id));
		const stale = allowed.filter((entry) => !used.has(entry.id));

		expect(unexplained.map(describeViolation), 'violations sérieuses non justifiées').toEqual([]);
		expect(stale.map((entry) => entry.id), 'justifications devenues inutiles').toEqual([]);
		for (const entry of allowed) {
			expect(entry.reason.trim().length, `${entry.id} : justification vide`).toBeGreaterThan(0);
		}
	});
}

test('les journaux exposent une table sémantique (role table + columnheader)', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await signInForScreen(page, A11Y_SCREENS.find((screen) => screen.id === 'dashboard-journaux')!);
	await page.goto('/web/#/dashboard/logs');
	await page.getByTestId('log-row').first().waitFor();

	await expect(page.getByRole('table')).toBeVisible();
	await expect(page.getByRole('columnheader')).toHaveCount(3);
	await expect(page.getByRole('row')).toHaveCount(3);
	await expect(page.getByRole('link', { name: 'log_20261203.log' }).first()).toBeVisible();

	// La règle mécanique d'alignement de la porte visuelle sélectionne
	// `table, [role="table"], [role="grid"]` : elle doit contrôler les trois
	// colonnes de cette grille ARIA, pas seulement les tables natives.
	const audit = await page.evaluate(collectRules, { config: {} });
	const headerAlign = audit.checks.find((check) => check.rule === 'header-align');
	expect(headerAlign?.status).toBe('pass');
	expect(headerAlign?.checked).toBe(3);
	expect(audit.failures.filter((failure) => failure.rule === 'header-align')).toEqual([]);
});
