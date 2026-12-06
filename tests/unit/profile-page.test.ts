import { afterEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type UserDto, type UserPolicy } from '#lib/api/index.js';
import UserProfilePage from '../../src/lib/profile/UserProfilePage.svelte';
import { resolveLocation, type MatchedResolution } from '../../src/lib/router/match.js';
import { JELLYFIN_ORIGIN, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'profile-current-user';
const OTHER_ID = 'profile-other-user';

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
		Id: USER_ID,
		Name: 'Camille',
		PrimaryImageTag: 'tag-init',
		Policy: policy(),
		...overrides
	};
}

function resolution(hash = '#/userprofile'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'profile-page-token',
		deviceInfo: { id: 'profile-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

interface Installed {
	readonly uploads: Array<{ userId: string | null; contentType: string | null; body: string }>;
	readonly deletes: Array<string | null>;
	readonly passwords: unknown[];
	readonly current: () => UserDto;
}

interface InstallOptions {
	readonly current?: UserDto;
	readonly target?: UserDto;
	readonly passwordStatus?: number;
	readonly failLoad?: boolean;
	readonly failUpload?: boolean;
}

/** Installe les routes du profil : compte courant, cible éventuelle, avatar et mot de passe. */
function install(options: InstallOptions = {}): Installed {
	const uploads: Array<{ userId: string | null; contentType: string | null; body: string }> = [];
	const deletes: Array<string | null> = [];
	const passwords: unknown[] = [];
	let current = options.current ?? user();

	server.use(
		http.get(`${JELLYFIN_ORIGIN}/Users/Me`, () => {
			if (options.failLoad) return new HttpResponse(null, { status: 500 });
			return HttpResponse.json(current);
		}),
		http.get(`${JELLYFIN_ORIGIN}/Users/:userId`, ({ request }) => {
			const userId = new URL(request.url).pathname.split('/').at(-1);
			if (userId === OTHER_ID) return HttpResponse.json(options.target ?? user({ Id: OTHER_ID, Name: 'Léa' }));
			return HttpResponse.json(current);
		}),
		http.post(`${JELLYFIN_ORIGIN}/Users/:userId/Images/Primary`, async ({ request }) => {
			const userId = new URL(request.url).pathname.split('/')[2];
			uploads.push({
				userId,
				contentType: request.headers.get('content-type'),
				body: await request.text()
			});
			if (options.failUpload) return new HttpResponse(null, { status: 500 });
			// Le serveur renvoie un nouveau tag : c'est lui qui casse le cache de l'avatar.
			current = { ...current, PrimaryImageTag: 'tag-uploaded' };
			return new HttpResponse(null, { status: 204 });
		}),
		http.delete(`${JELLYFIN_ORIGIN}/Users/:userId/Images/Primary`, ({ request }) => {
			deletes.push(new URL(request.url).pathname.split('/')[2]);
			current = { ...current, PrimaryImageTag: undefined };
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Users/:userId/Password`, async ({ request }) => {
			passwords.push(await request.json());
			return new HttpResponse(null, { status: options.passwordStatus ?? 204 });
		})
	);

	return { uploads, deletes, passwords, current: () => current };
}

async function renderPage(hash = '#/userprofile', client = createClient()) {
	return renderWithProviders(UserProfilePage, {
		props: { resolution: resolution(hash), client }
	});
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('profil — identité', () => {
	it('affiche le nom et l’avatar avec le tag courant', async () => {
		const mock = install();
		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 2, name: 'Camille' })).toBeInTheDocument();
		await waitFor(() =>
			expect(view.getByTestId('user-avatar').querySelector('img')?.getAttribute('src')).toContain(
				'tag=tag-init'
			)
		);
		expect(mock.current().PrimaryImageTag).toBe('tag-init');
	});

	it('un utilisateur non administrateur sans accès aux préférences ne voit pas les actions d’avatar', async () => {
		install({
			current: user({
				PrimaryImageTag: undefined,
				Policy: policy({ EnableUserPreferenceAccess: false })
			})
		});
		const view = await renderPage();

		expect(await view.findByRole('heading', { level: 2, name: 'Camille' })).toBeInTheDocument();
		expect(view.queryByRole('button', { name: 'Ajouter une image' })).toBeNull();
		expect(view.queryByRole('button', { name: "Supprimer l'image" })).toBeNull();
	});

	it('affiche l’état d’erreur quand le chargement échoue', async () => {
		install({ failLoad: true });
		const view = await renderPage();

		expect(await view.findByRole('alert')).toHaveTextContent('Impossible');
	});
});

describe('profil — avatar', () => {
	it('téléverse une image valide puis recharge l’utilisateur (cache-busting)', async () => {
		const mock = install();
		const view = await renderPage();

		const input = (await view.findByTestId('profile-avatar-input')) as HTMLInputElement;
		const file = new File(['avatar-bytes'], 'avatar.png', { type: 'image/png' });
		await fireEvent.change(input, { target: { files: [file] } });

		await waitFor(() => expect(mock.uploads).toHaveLength(1));
		expect(mock.uploads[0]?.userId).toBe(USER_ID);
		// Type MIME réel du fichier, pas le fourre-tout `image/*` du SDK.
		expect(mock.uploads[0]?.contentType).toBe('image/png');
		// Corps = octets du fichier en base64 : on le décode et on retrouve l'original.
		expect(atob(mock.uploads[0]?.body ?? '')).toBe('avatar-bytes');

		await waitFor(() =>
			expect(view.getByTestId('user-avatar').querySelector('img')?.getAttribute('src')).toContain(
				'tag=tag-uploaded'
			)
		);
	});

	it('refuse un fichier qui n’est pas une image sans appeler le serveur', async () => {
		const mock = install();
		const view = await renderPage();

		const input = (await view.findByTestId('profile-avatar-input')) as HTMLInputElement;
		await fireEvent.change(input, {
			target: { files: [new File(['texte'], 'note.txt', { type: 'text/plain' })] }
		});

		expect(await view.findByRole('alert')).toHaveTextContent('fichier image');
		expect(mock.uploads).toHaveLength(0);
	});

	it('affiche une erreur si le serveur refuse l’image et retire l’aperçu', async () => {
		install({ failUpload: true });
		const view = await renderPage();

		const input = (await view.findByTestId('profile-avatar-input')) as HTMLInputElement;
		await fireEvent.change(input, {
			target: { files: [new File(['avatar-bytes'], 'avatar.png', { type: 'image/png' })] }
		});

		expect(await view.findByRole('alert')).toHaveTextContent("L'envoi de l'image");
		await waitFor(() =>
			expect(view.getByTestId('user-avatar').querySelector('img')?.getAttribute('src')).toContain(
				'tag=tag-init'
			)
		);
	});

	// Le DELETE puis le rechargement du profil attendent la livraison XHR de
	// happy-dom (4 s mesurés) : timeout explicite pour ne pas flirter avec le 5 s
	// par défaut, sans masquer d'assertion.
	it('supprime l’avatar après confirmation et retombe sur les initiales', async () => {
		const mock = install();
		const view = await renderPage();

		await fireEvent.click(await view.findByRole('button', { name: "Supprimer l'image" }));
		const dialog = await view.findByRole('dialog');
		await fireEvent.click(dialog.querySelector('button.danger') as HTMLButtonElement);

		await waitFor(() => expect(mock.deletes).toEqual([USER_ID]));
		await waitFor(() => expect(view.getByTestId('user-avatar').querySelector('img')).toBeNull());
		expect(view.getByTestId('user-avatar-initials')).toHaveTextContent('C');
	}, 15_000);
});

describe('profil — mot de passe', () => {
	it('envoie le mot de passe actuel et le nouveau, puis confirme', async () => {
		const mock = install();
		const view = await renderPage();

		await view.findByTestId('user-password-panel');
		await fireEvent.input(view.getByLabelText('Mot de passe actuel'), {
			target: { value: 'ancien' }
		});
		await fireEvent.input(view.getByLabelText('Nouveau mot de passe'), {
			target: { value: 'nouveau' }
		});
		await fireEvent.input(view.getByLabelText('Confirmer le nouveau mot de passe'), {
			target: { value: 'nouveau' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder le mot de passe' }));

		await waitFor(() => expect(mock.passwords).toHaveLength(1));
		expect(mock.passwords[0]).toEqual({ CurrentPw: 'ancien', NewPw: 'nouveau' });
		expect(view.getByRole('status')).toHaveTextContent('Mot de passe sauvegardé');
	});

	it('affiche le message du serveur quand le mot de passe actuel est refusé', async () => {
		install({ passwordStatus: 401 });
		const view = await renderPage();

		await view.findByTestId('user-password-panel');
		await fireEvent.input(view.getByLabelText('Nouveau mot de passe'), {
			target: { value: 'nouveau' }
		});
		await fireEvent.input(view.getByLabelText('Confirmer le nouveau mot de passe'), {
			target: { value: 'nouveau' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder le mot de passe' }));

		expect(await view.findByRole('alert')).toHaveTextContent('mot de passe incorrect');
	});

	it('refuse une confirmation différente avant tout appel', async () => {
		const mock = install();
		const view = await renderPage();

		await view.findByTestId('user-password-panel');
		await fireEvent.input(view.getByLabelText('Nouveau mot de passe'), {
			target: { value: 'abc' }
		});
		await fireEvent.input(view.getByLabelText('Confirmer le nouveau mot de passe'), {
			target: { value: 'abd' }
		});
		await fireEvent.click(view.getByRole('button', { name: 'Sauvegarder le mot de passe' }));

		expect(await view.findByRole('alert')).toHaveTextContent('correspondre');
		expect(mock.passwords).toHaveLength(0);
	});
});

describe('profil — compte ciblé', () => {
	it('charge le compte demandé en query pour un administrateur', async () => {
		install({ target: user({ Id: OTHER_ID, Name: 'Léa', PrimaryImageTag: 'tag-lea' }) });
		const view = await renderPage(`#/userprofile?userId=${OTHER_ID}`);

		expect(await view.findByRole('heading', { level: 2, name: 'Léa' })).toBeInTheDocument();
		await waitFor(() =>
			expect(view.getByTestId('user-avatar').querySelector('img')?.getAttribute('src')).toContain(
				'tag=tag-lea'
			)
		);
	});
});
