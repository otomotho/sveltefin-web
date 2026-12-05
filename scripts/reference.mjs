import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Référence épinglée, lue depuis `version.json`.
 *
 * Source unique : un script qui code le commit en dur se désynchronise au premier
 * bump (vécu au passage 6d967b1 → 4be956d). `version.json` est la seule vérité,
 * `parity-inventory.mjs` en dérive déjà sa REFERENCE.
 */
export function pinnedReference() {
	const raw = readFileSync(resolve(SCRIPT_DIR, '..', 'version.json'), 'utf8');
	const version = JSON.parse(raw);
	const reference = version.reference ?? {};
	return {
		...reference,
		shortCommit: typeof reference.commit === 'string' ? reference.commit.slice(0, 7) : ''
	};
}
