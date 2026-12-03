import { fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'bun:test';

import { createJellyfinApiClient, type UserDto } from '#lib/api/index.js';
import UserAvatar from '#lib/dashboard/users/UserAvatar.svelte';

const client = createJellyfinApiClient({
	baseUrl: 'http://jellyfin.test',
	accessToken: 'avatar-token',
	deviceInfo: { id: 'avatar-device', name: 'Bun test' },
	timeoutMs: 1_000,
	retry: { maxRetries: 0, delayMs: 0 }
});

function user(overrides: Partial<UserDto> = {}): UserDto {
	return {
		Id: 'user-avatar-1',
		Name: 'Camille',
		PrimaryImageTag: 'tag-avatar',
		Policy: { IsAdministrator: false, AuthenticationProviderId: '', PasswordResetProviderId: '' },
		...overrides
	};
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('avatar utilisateur — repli sur les initiales', () => {
	it('rend les initiales sous l’image et bascule dessus quand l’image échoue', async () => {
		const view = render(UserAvatar, { props: { user: user(), client } });

		expect(view.getByTestId('user-avatar-initials')).toHaveTextContent('C');
		const image = view.container.querySelector('img');
		expect(image).not.toBeNull();
		expect(image?.getAttribute('src')).toContain('/Users/user-avatar-1/Images/Primary');

		await fireEvent.error(image!);

		// 404 réel en e2e : ici l'événement `error` fait exactement la même bascule.
		expect(view.container.querySelector('img')).toBeNull();
		expect(view.getByTestId('user-avatar-initials')).toHaveTextContent('C');
	});

	it('n’émet aucune requête image sans tag d’image primaire', () => {
		const view = render(UserAvatar, {
			props: { user: user({ PrimaryImageTag: null }), client }
		});

		expect(view.container.querySelector('img')).toBeNull();
		expect(view.getByTestId('user-avatar-initials')).toHaveTextContent('C');
	});

	it('prend la première et la dernière initiale d’un nom complet', () => {
		const view = render(UserAvatar, {
			props: { user: user({ Name: 'Camille Moreau', PrimaryImageTag: null }), client }
		});

		expect(view.getByTestId('user-avatar-initials')).toHaveTextContent('CM');
	});
});
