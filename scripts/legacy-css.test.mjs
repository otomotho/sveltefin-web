// Tests hors ligne de la compatibilité CSS Chromium 87 (JMP 1.12).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { rewriteLegacyWhere } from './legacy-css.mjs';

describe('compatibilité CSS Chromium 87', () => {
	it('retire :where() autour du scope Svelte', () => {
		const css = '.icon-button.svelte-abc123 svg:where(.svelte-abc123){width:24px}';

		assert.equal(
			rewriteLegacyWhere(css),
			'.icon-button.svelte-abc123 svg.svelte-abc123{width:24px}'
		);
	});

	it('laisse les autres :where() intacts', () => {
		const css = ':where(input,select,textarea,button){min-height:44px}';

		assert.equal(rewriteLegacyWhere(css), css);
	});

	it('réécrit plusieurs occurrences dans la même feuille', () => {
		const css =
			'.a.svelte-1 svg:where(.svelte-1){fill:none}.b.svelte-2 .c:where(.svelte-2){gap:4px}';

		assert.equal(
			rewriteLegacyWhere(css),
			'.a.svelte-1 svg.svelte-1{fill:none}.b.svelte-2 .c.svelte-2{gap:4px}'
		);
	});
});
