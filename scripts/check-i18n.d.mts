export interface HardcodedFinding {
	kind: 'text' | 'attribute';
	name?: string;
	value: string;
}

export interface CheckReport {
	ok: boolean;
	errors: string[];
	stats: {
		locales: number;
		keys: number;
		usedKeys: number;
		hardcoded: number;
	};
}

export const REPO_ROOT: string;
export const STRINGS_DIR: string;
export const SOURCE_DIR: string;
export const LEGACY_HARDCODED_ALLOWLIST: Set<string>;
export function extractUsedKeys(source: string): string[];
export function findHardcodedText(source: string): HardcodedFinding[];
export function collectSourceFiles(root?: string): string[];
export function missingKeys(usedKeys: string[], catalog: Record<string, string>): string[];
export function checkI18n(root?: string): CheckReport;
