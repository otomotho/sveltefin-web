import { describe, expect, it } from 'bun:test';

import type { UserDto, UserPolicy } from '#lib/api/index.js';
import {
	canDeleteAvatar,
	canUploadAvatar,
	isAvatarImage,
	requestedProfileUserId
} from '../../src/lib/profile/model.js';

function policy(overrides: Partial<UserPolicy> = {}): UserPolicy {
	return {
		IsAdministrator: false,
		EnableUserPreferenceAccess: true,
		AuthenticationProviderId: 'Default',
		PasswordResetProviderId: 'Default',
		...overrides
	};
}

function user(overrides: Partial<UserDto> = {}): UserDto {
	return {
		Id: 'profile-user-1',
		Name: 'Camille',
		Policy: policy(),
		...overrides
	};
}

describe('profil — validation du fichier avatar', () => {
	it('accepte uniquement un type MIME image/*', () => {
		expect(isAvatarImage({ type: 'image/png' })).toBe(true);
		expect(isAvatarImage({ type: 'image/jpeg' })).toBe(true);
		expect(isAvatarImage({ type: 'image/webp' })).toBe(true);
		expect(isAvatarImage({ type: 'text/plain' })).toBe(false);
		expect(isAvatarImage({ type: 'application/pdf' })).toBe(false);
		expect(isAvatarImage(undefined)).toBe(false);
		expect(isAvatarImage(null)).toBe(false);
	});

	it('refuse un fichier sans type MIME', () => {
		expect(isAvatarImage({ type: '' })).toBe(false);
	});
});

describe('profil — permissions avatar', () => {
	it('propose l’ajout seulement sans image et avec le droit de préférences', () => {
		const current = user();
		expect(canUploadAvatar(current, user({ PrimaryImageTag: undefined }))).toBe(true);
		// Même règle que la référence : une image existante masque le bouton d'ajout.
		expect(canUploadAvatar(current, user({ PrimaryImageTag: 'tag' }))).toBe(false);
		expect(
			canUploadAvatar(current, user({ PrimaryImageTag: undefined, Policy: policy({ EnableUserPreferenceAccess: false }) }))
		).toBe(false);
	});

	it('un administrateur peut modifier l’avatar d’un compte sans accès aux préférences', () => {
		const admin = user({ Policy: policy({ IsAdministrator: true }) });
		expect(
			canUploadAvatar(admin, user({ PrimaryImageTag: undefined, Policy: policy({ EnableUserPreferenceAccess: false }) }))
		).toBe(true);
	});

	it('la suppression n’est proposée que si une image existe', () => {
		expect(canDeleteAvatar(user({ PrimaryImageTag: 'tag' }))).toBe(true);
		expect(canDeleteAvatar(user({ PrimaryImageTag: undefined }))).toBe(false);
	});
});

describe('profil — identifiant demandé', () => {
	it('lit userId dans la query brute, sans dépendre du schéma typé', () => {
		expect(requestedProfileUserId(new URLSearchParams('userId=abc'))).toBe('abc');
		expect(requestedProfileUserId(new URLSearchParams('userId='))).toBeNull();
		expect(requestedProfileUserId(new URLSearchParams(''))).toBeNull();
		expect(requestedProfileUserId(undefined)).toBeNull();
	});
});
