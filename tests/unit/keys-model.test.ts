import { describe, expect, it } from 'bun:test';

import type { AuthenticationInfo } from '#lib/api/index.js';

import { findCreatedKey, formatKeyDate } from '../../src/lib/dashboard/keys/model.js';

function key(overrides: Partial<AuthenticationInfo> = {}): AuthenticationInfo {
	return {
		Id: 0,
		AccessToken: 'token-a',
		AppName: 'Salon',
		DateCreated: '2026-12-03T10:00:00.0000000Z',
		...overrides
	};
}

describe('modèle des clés API', () => {
	it('identifier la clé nouvellement créée par différence de jetons', () => {
		const before = [key()];
		const after = [key(), key({ AccessToken: 'token-b', AppName: 'Tablette' })];

		expect(findCreatedKey(before, after, 'Tablette')?.AccessToken).toBe('token-b');
	});

	it('accepte un nom dupliqué et rend la nouvelle clé, pas l’ancienne', () => {
		const before = [key(), key({ AccessToken: 'token-b' })];
		const after = [
			key(),
			key({ AccessToken: 'token-b' }),
			key({ AccessToken: 'token-c', DateCreated: '2026-12-03T11:00:00.0000000Z' })
		];

		expect(findCreatedKey(before, after, 'Salon')?.AccessToken).toBe('token-c');
	});

	it('retourne undefined quand la liste ne contient aucune clé nouvelle', () => {
		const before = [key()];

		expect(findCreatedKey(before, [key()], 'Salon')).toBeUndefined();
	});

	it('ignore une clé existante dont le jeton est absent', () => {
		const before = [key({ AccessToken: undefined })];
		const after = [key({ AccessToken: undefined }), key({ AccessToken: 'token-b' })];

		expect(findCreatedKey(before, after, 'Salon')?.AccessToken).toBe('token-b');
	});

	it('formate la date comme la référence (date moyenne, heure courte)', () => {
		expect(formatKeyDate('2026-12-03T10:00:00.0000000Z', 'fr')).toContain('2026');
		expect(formatKeyDate(undefined, 'fr')).toBe('');
		expect(formatKeyDate('pas-une-date', 'fr')).toBe('');
	});
});
