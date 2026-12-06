// Tests hors ligne du gate « stricte identité d'API » (#226).
//
// Ils couvrent la mécanique de comparaison (et non le contenu du dépôt) :
// normalisation des chemins, joker de verbe, placeholders, couverture des
// exceptions et détection des exceptions mortes.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatEndpoint, pathSegments } from './api-reference.mjs';
import { endpointMatches, reconcile } from './api-identity.mjs';

describe('normalisation des chemins', () => {
	it('remplace chaque interpolation par un segment dynamique', () => {
		assert.deepEqual(pathSegments('/Items/{itemId}/Images/Primary'), [
			'items',
			'{}',
			'images',
			'primary'
		]);
		assert.deepEqual(pathSegments('Users/${userId}/Items/${itemId}'), [
			'users',
			'{}',
			'items',
			'{}'
		]);
	});

	it('fusionne les placeholders collés dans un même segment (suffixe optionnel)', () => {
		assert.deepEqual(pathSegments('/Items/{id}/Images/{type}{index}'), [
			'items',
			'{}',
			'images',
			'{}'
		]);
	});

	it('insensible à la casse et à l’absence de slash initial', () => {
		assert.equal(formatEndpoint('get', 'Users/Me'), formatEndpoint('GET', '/users/me'));
	});
});

describe('appariement d’un endpoint', () => {
	const reference = { verb: 'GET', segments: ['users', '{}', 'items', '{}'] };

	it('accepte une valeur concrète là où la référence a un placeholder', () => {
		assert.equal(endpointMatches({ verb: 'GET', path: '/Users/abc/Items/def' }, reference), true);
	});

	it('refuse un nombre de segments différent', () => {
		assert.equal(endpointMatches({ verb: 'GET', path: '/Users/abc/Items' }, reference), false);
	});

	it('refuse un verbe différent', () => {
		assert.equal(endpointMatches({ verb: 'POST', path: '/Users/abc/Items/def' }, reference), false);
	});

	it('accepte n’importe quel verbe quand la référence l’ignore (`*`)', () => {
		assert.equal(
			endpointMatches({ verb: 'POST', path: '/collections/abc/items' }, {
				verb: '*',
				segments: ['collections', '{}', 'items']
			}),
			true
		);
	});

	it('accepte notre placeholder face à un segment littéral', () => {
		assert.equal(
			endpointMatches({ verb: 'GET', path: '/Users/{userId}/Items/{itemId}' }, reference),
			true
		);
	});
});

describe('couverture des exceptions', () => {
	const gap = (method, display) => ({
		method,
		file: 'src/lib/api/domains/x.ts',
		endpoint: { verb: display.split(' ')[0], path: display.split(' ').slice(1).join(' ') },
		display
	});

	it('signale un écart non justifié', () => {
		const result = reconcile([gap('getX', 'POST /Foo')], []);
		assert.equal(result.gaps.length, 1);
		assert.equal(result.problems.length, 1);
		assert.match(result.problems[0], /getX/);
		assert.match(result.problems[0], /POST \/foo/);
	});

	it('accepte une exception qui couvre l’écart, même avec une autre casse', () => {
		const result = reconcile(
			[gap('setFavorite', 'POST /UserFavoriteItems/{itemId}')],
			[
				{
					method: 'setFavorite',
					endpoint: 'POST /userfavoriteitems/{itemId}',
					reason: 'route SDK équivalente',
					since: '2026-12-06'
				}
			]
		);
		assert.deepEqual(result.problems, []);
		assert.ok(result.gaps[0].justified);
	});

	it('échoue sur une exception morte', () => {
		const result = reconcile(
			[],
			[{ method: 'getGone', endpoint: 'GET /Nope', reason: 'plus utilisé', since: '2026-12-06' }]
		);
		assert.equal(result.problems.length, 1);
		assert.match(result.problems[0], /exception morte/);
	});

	it('échoue sur une exception mal formée', () => {
		const result = reconcile([], [{ method: 'getX', endpoint: '/pas-de-verbe' }]);
		assert.ok(result.problems.length > 0);
	});
});
