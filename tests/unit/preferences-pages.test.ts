import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type UserDto, type UserConfiguration } from '#lib/api/index.js';
import DisplayPreferencesPage from '#lib/preferences/DisplayPreferencesPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import { JELLYFIN_ORIGIN, jellyfinHandlers, server, setupJellyfinApi } from '../helpers/msw';
import { renderWithProviders } from '../helpers/render';

setupJellyfinApi();

const USER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function resolution(hash = '#/mypreferencesdisplay'): MatchedResolution {
	const matched = resolveLocation(hash);
	expect(matched.kind).toBe('route');
	if (matched.kind !== 'route') throw new Error('route attendue');
	return matched;
}

function createClient() {
	return createJellyfinApiClient({
		baseUrl: JELLYFIN_ORIGIN,
		accessToken: 'preferences-page-token',
		deviceInfo: { id: 'preferences-page-device', name: 'Bun test' },
		timeoutMs: 1_000,
		retry: { maxRetries: 0, delayMs: 0 }
	});
}

function configuration(overrides: Partial<UserConfiguration> = {}): UserConfiguration {
	return {
		DisplayMissingEpisodes: false,
		OrderedViews: [],
		GroupedFolders: [],
		LatestItemsExcludes: [],
		MyMediaExcludes: [],
		...overrides
	};
}

function user(overrides: Partial<UserDto> = {}): UserDto {
	return {
		Id: USER_ID,
		Name: 'Camille',
		Configuration: configuration(),
		Policy: {
			IsAdministrator: false,
			AuthenticationProviderId: 'Default',
			PasswordResetProviderId: 'Default'
		},
		...overrides
	};
}

interface State {
	displayPosts: unknown[];
	configurationPosts: UserConfiguration[];
}

function install(options: { configuration?: UserConfiguration; customPrefs?: Record<string, string> } = {}): State {
	const state: State = { displayPosts: [], configurationPosts: [] };
	const current = user({ Configuration: options.configuration ?? configuration() });

	server.use(
		jellyfinHandlers.currentUser(current),
		http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
		http.get(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, () =>
			HttpResponse.json({ Id: 'usersettings', CustomPrefs: options.customPrefs ?? {} })
		),
		http.post(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, async ({ request }) => {
			state.displayPosts.push(await request.json());
			return new HttpResponse(null, { status: 204 });
		}),
		http.post(`${JELLYFIN_ORIGIN}/Users/Configuration`, async ({ request }) => {
			state.configurationPosts.push((await request.json()) as UserConfiguration);
			return new HttpResponse(null, { status: 204 });
		})
	);

	return state;
}

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	localStorage.clear();
});

describe('page de préférences d’affichage', () => {
	it('affiche les défauts de la référence et n’écrit rien avant le clic sur Enregistrer', async () => {
		const state = install();
		const { findByTestId, findByLabelText } = await renderWithProviders(DisplayPreferencesPage, {
			props: { resolution: resolution(), client: createClient() }
		});

		expect(await findByTestId('display-preferences-page')).toBeTruthy();
		expect(((await findByLabelText("Langue d'affichage")) as HTMLSelectElement).value).toBe('');
		expect(((await findByLabelText('Thème')) as HTMLSelectElement).value).toBe('dark');
		expect(((await findByLabelText('Taille des pages de la médiathèque')) as HTMLInputElement).value).toBe('100');
		expect(((await findByLabelText("Délai d'expiration dans 'À suivre'")) as HTMLInputElement).value).toBe('365');
		expect(((await findByLabelText('Animations plus rapides')) as HTMLInputElement).checked).toBe(true);
		expect(((await findByLabelText('Bannière des détails')) as HTMLInputElement).checked).toBe(true);

		expect(state.displayPosts).toEqual([]);
		expect(state.configurationPosts).toEqual([]);
	});

	it('enregistre les préférences une seule fois et applique thème + langue', async () => {
		const state = install();
		const { findByTestId, findByLabelText, getByRole } = await renderWithProviders(
			DisplayPreferencesPage,
			{ props: { resolution: resolution(), client: createClient() } }
		);

		await findByTestId('display-preferences-page');

		await fireEvent.change(await findByLabelText("Langue d'affichage"), { target: { value: 'fr' } });
		await fireEvent.change(await findByLabelText('Thème'), { target: { value: 'light' } });
		await fireEvent.click(await findByLabelText('Animations plus rapides'));
		await fireEvent.input(await findByLabelText('Taille des pages de la médiathèque'), {
			target: { value: '50' }
		});
		await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.configurationPosts).toHaveLength(1));
		expect(state.displayPosts).toEqual([]);
		expect(state.configurationPosts[0]).toMatchObject({
			DisplayMissingEpisodes: false,
			OrderedViews: []
		});
		expect(localStorage.getItem('language')).toBe('fr');
		expect(localStorage.getItem('appTheme')).toBe('light');
		expect(localStorage.getItem(`${USER_ID}-fastFadein`)).toBe('false');
		expect(localStorage.getItem(`${USER_ID}-libraryPageSize`)).toBe('50');
		expect(within(document.body).getByText(/Paramètres enregistrés/)).toBeTruthy();
	});
});
