import { describe, expect, it } from 'bun:test';

import { itemHref } from '../../src/lib/router/item-route.js';

const ID = 'db4c1708cbb5dd1676284a40f2950aba';

describe('route d’un item (getRouteUrl de la référence)', () => {
	it.each([
		['movies', '#/movies'],
		['tvshows', '#/tv'],
		['music', '#/music'],
		['books', '#/books'],
		['musicvideos', '#/musicvideos'],
		['boxsets', '#/boxsets'],
		['playlists', '#/playlists']
	])('ouvre une CollectionFolder %s sur sa vue', (collectionType, view) => {
		expect(itemHref({ Id: ID, Type: 'CollectionFolder', CollectionType: collectionType })).toBe(
			`${view}?topParentId=${ID}&collectionType=${collectionType}`
		);
	});

	it('ouvre homevideos sans collectionType (comme la référence)', () => {
		expect(itemHref({ Id: ID, Type: 'CollectionFolder', CollectionType: 'homevideos' })).toBe(
			`#/homevideos?topParentId=${ID}`
		);
	});

	it('ouvre livetv sans topParentId (comme la référence)', () => {
		expect(itemHref({ Id: ID, Type: 'CollectionFolder', CollectionType: 'livetv' })).toBe(
			'#/livetv?collectionType=livetv'
		);
	});

	it('ouvre un CollectionFolder sans CollectionType sur la vue mixte', () => {
		expect(itemHref({ Id: ID, Type: 'CollectionFolder', CollectionType: null })).toBe(
			`#/mixed?topParentId=${ID}&collectionType=mixed`
		);
	});

	it('garde la fiche détails pour un média normal', () => {
		expect(itemHref({ Id: ID, Type: 'Movie', CollectionType: null })).toBe(`#/details?id=${ID}`);
	});

	it('encode l’identifiant', () => {
		expect(itemHref({ Id: 'a b/c', Type: 'Movie' })).toBe('#/details?id=a%20b%2Fc');
	});

	it('rend une route neutre sans item', () => {
		expect(itemHref(undefined)).toBe('#/');
	});
});
