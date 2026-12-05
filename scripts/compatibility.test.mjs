import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
	compareVersionsDesc,
	currentBlock,
	DOC_PATH,
	END,
	renderBlock,
	releaseTags,
	replaceBlock,
	row,
	shortCommit,
	START
} from './compatibility.mjs';

const entry = {
	version: '13.0.0',
	reference: {
		project: 'jellyfin/jellyfin-web',
		version: '13.0.0',
		commit: '6d967b1e8b1662bcbe03d27c41f391dd3288fcae',
		date: '2026-12-01'
	},
	compatibility: { jellyfinServer: '12.4.x' },
	date: '2026-12-05'
};

describe('ligne du tableau', () => {
	it('rend la version, le commit court, la version amont, le serveur et la date', () => {
		assert.equal(
			row(entry),
			'| `13.0.0` | `6d967b1` | `13.0.0` | `12.4.x` | 2026-12-05 |'
		);
	});

	it('ne devine pas ce qui manque : une entrée incomplète affiche ?', () => {
		assert.equal(row({ version: '1.0.0' }), '| `1.0.0` | ? | ? | ? | ? |');
	});

	it('tronque un commit à sept caractères et refuse un identifiant trop court', () => {
		assert.equal(shortCommit('abcdef1234567'), 'abcdef1');
		assert.equal(shortCommit('abc'), '');
		assert.equal(shortCommit(undefined), '');
	});
});

describe('bloc généré', () => {
	it('encadre le tableau par les marqueurs attendus', () => {
		const block = renderBlock([entry]);
		assert.ok(block.startsWith(START));
		assert.ok(block.trimEnd().endsWith(END));
		assert.match(block, /\| `13\.0\.0` \| `6d967b1` \|/);
	});

	it('remplace le bloc existant sans toucher au texte éditorial', () => {
		const before = `# Doc\n\n${START}\n\n| ancien |\n\n${END}\n\n## Politique\n\ntexte\n`;
		const after = replaceBlock(before, renderBlock([entry]));
		assert.match(after, /^# Doc\n/);
		assert.match(after, /## Politique\n\ntexte\n$/);
		assert.match(after, /`13\.0\.0`/);
		assert.doesNotMatch(after, /ancien/);
	});

	it('ajoute le bloc à la fin quand les marqueurs manquent', () => {
		const after = replaceBlock('# Doc\n\n## Politique\n', renderBlock([entry]));
		assert.match(after, /## Politique[\s\S]*<!-- compatibility:start -->/);
	});
});

describe('tri des versions', () => {
	it('classe en décroissant, y compris avec préfixe v', () => {
		const sorted = ['v13.0.0', 'v13.0.1', 'v12.4.0', 'v13.0.0-rc.1'].sort(compareVersionsDesc);
		assert.equal(sorted[0], 'v13.0.1');
		assert.ok(sorted.indexOf('v13.0.0') < sorted.indexOf('v12.4.0'));
	});
});

describe('document réel', () => {
	it('contient au moins une release et le bloc est à jour', (t) => {
		if (releaseTags().length === 0) {
			// Checkout superficiel (CI par défaut) : aucun tag n'est présent, la
			// matrice ne peut pas être régénérée. Le vrai contrôle tourne dans le
			// job `parity`, dont le checkout récupère les tags.
			t.skip('aucun tag dans ce clone');
			return;
		}
		const document = readFileSync(DOC_PATH, 'utf8');
		assert.match(document, /<!-- compatibility:start -->/);
		assert.match(document, /\| `13\.0\.0` \|/);
		assert.equal(replaceBlock(document, currentBlock()), document);
	});
});
