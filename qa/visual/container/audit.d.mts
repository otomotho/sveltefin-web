// Déclarations pour l'audit mécanique de la porte visuelle, importé par les
// tests e2e afin de prouver qu'une nouvelle table sémantique est bien couverte
// par la règle d'alignement (`table, [role="table"], [role="grid"]`).

export interface AuditFailure {
	rule: string;
	label: string;
	message: string;
}

export interface AuditCheck {
	rule: string;
	status: 'pass' | 'fail';
	checked: number;
}

export interface AuditResult {
	failures: AuditFailure[];
	checks: AuditCheck[];
}

export function collectRules(options?: { config?: Record<string, unknown> }): AuditResult;

export function applySelftest(options: {
	rule: string;
	config?: Record<string, unknown>;
}): string;

export function installFocusAnchor(): void;

export function focusProbe(): Record<string, unknown>;
