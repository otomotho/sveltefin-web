import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseTag } from './version.mjs';

describe('tag de release', () => {
	it('accepte une release amont (v12.4.0)', () => {
		assert.equal(parseTag('v12.4.0'), '12.4.0');
	});

	it('accepte un build downstream de la base amont (v12.4.0+1)', () => {
		// Le suffixe `+N` est une métadonnée SemVer : la base reste 12.4.0 et on
		// n'occupe jamais un numéro que jellyfin-web pourrait publier.
		assert.equal(parseTag('v12.4.0+1'), '12.4.0+1');
	});

	it('accepte toujours une pré-version de l’amont (v12.4.0-rc.1)', () => {
		assert.equal(parseTag('v12.4.0-rc.1'), '12.4.0-rc.1');
	});

	it('refuse un tag non semver', () => {
		assert.throws(() => parseTag('v12.4'), /tag invalide/);
	});
});
