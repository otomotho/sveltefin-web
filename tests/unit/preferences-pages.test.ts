import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';

import { createJellyfinApiClient, type UserDto, type UserConfiguration } from '#lib/api/index.js';
import ControlsPreferencesPage from '#lib/preferences/ControlsPreferencesPage.svelte';
import DisplayPreferencesPage from '#lib/preferences/DisplayPreferencesPage.svelte';
import HomePreferencesPage from '#lib/preferences/HomePreferencesPage.svelte';
import PlaybackPreferencesPage from '#lib/preferences/PlaybackPreferencesPage.svelte';
import PreferencesMenuPage from '#lib/preferences/PreferencesMenuPage.svelte';
import SubtitlePreferencesPage from '#lib/preferences/SubtitlePreferencesPage.svelte';
import { resolveLocation, type MatchedResolution } from '#lib/router/match.js';
import {
	realCastReceivers,
	realCultures,
	realDisplayPreferences,
	realUser
} from '../fixtures/api/real-server';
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
		http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Configuration`, async ({ request }) => {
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

describe('page de préférences de lecture', () => {
	function installPlayback() {
		const state = { displayPosts: [] as unknown[], configurationPosts: [] as UserConfiguration[] };
		const current = user({ Configuration: configuration() });

		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.get(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, () =>
				HttpResponse.json({ Id: 'usersettings', CustomPrefs: {} })
			),
			http.post(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, async ({ request }) => {
				state.displayPosts.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Configuration`, async ({ request }) => {
				state.configurationPosts.push((await request.json()) as UserConfiguration);
				return new HttpResponse(null, { status: 204 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([
					{ ThreeLetterISOLanguageName: 'fre', DisplayName: 'Français' },
					{ ThreeLetterISOLanguageName: 'eng', DisplayName: 'English' }
				])
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Info`, () =>
				HttpResponse.json({ CastReceiverApplications: [] })
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Endpoint`, () =>
				HttpResponse.json({ IsInNetwork: true })
			)
		);

		return state;
	}

	/** Réponses exactes d'un serveur neuf : cultures dupliquées, CustomPrefs à null. */
	function installPlaybackRealServer() {
		const current = realUser(USER_ID);

		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.get(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, () =>
				HttpResponse.json(realDisplayPreferences)
			),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () => HttpResponse.json(realCultures)),
			http.get(`${JELLYFIN_ORIGIN}/System/Info`, () =>
				HttpResponse.json({ CastReceiverApplications: realCastReceivers })
			),
			http.get(`${JELLYFIN_ORIGIN}/System/Endpoint`, () =>
				HttpResponse.json({ IsLocal: false, IsInNetwork: true })
			)
		);
	}

	it('rend un serveur neuf aux cultures dupliquées sans planter', async () => {
		installPlaybackRealServer();
		const { findByTestId, findByLabelText } = await renderWithProviders(
			PlaybackPreferencesPage,
			{ props: { resolution: resolution('#/mypreferencesplayback'), client: createClient() } }
		);

		await findByTestId('playback-preferences-page');
		const language = (await findByLabelText('Langue audio préférée')) as HTMLSelectElement;
		// Le serveur renvoie `zho` cinq fois ; le <select> doit avoir une seule
		// option par valeur, sinon Svelte lève `each_key_duplicate`.
		expect(language.querySelectorAll('option[value="zho"]')).toHaveLength(1);
		expect(language.querySelectorAll('option[value="por"]')).toHaveLength(1);
		expect(language.querySelectorAll('option[value="spa"]')).toHaveLength(1);
		expect(language.value).toBe('');
	});

	it('affiche les défauts de lecture et enregistre chaque clé une seule fois', async () => {
		const state = installPlayback();
		const { findByTestId, findByLabelText, getByRole } = await renderWithProviders(
			PlaybackPreferencesPage,
			{ props: { resolution: resolution('#/mypreferencesplayback'), client: createClient() } }
		);

		await findByTestId('playback-preferences-page');
		expect(((await findByLabelText('Nombre maximal de canaux audio autorisés')) as HTMLSelectElement).value).toBe('-1');
		expect(((await findByLabelText("Langue audio préférée")) as HTMLSelectElement).value).toBe('');
		expect(((await findByLabelText('Mode cinéma')) as HTMLInputElement).checked).toBe(true);
		expect(((await findByLabelText('Durée des sauts en avant')) as HTMLSelectElement).value).toBe('30000');
		expect(((await findByLabelText("Normalisation de l'audio")) as HTMLSelectElement).value).toBe(
			'TrackGain'
		);

		await fireEvent.change(await findByLabelText('Durée des sauts en avant'), { target: { value: '15000' } });
		await fireEvent.change(await findByLabelText('Langue audio préférée'), {
			target: { value: 'fre' }
		});
		await fireEvent.click(await findByLabelText('Utiliser le flux audio par défaut quelle que soit la langue'));
		await fireEvent.click(await findByLabelText('Mode cinéma'));
		await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.configurationPosts).toHaveLength(1));
		expect(state.displayPosts).toHaveLength(1);
		expect(state.configurationPosts[0]).toMatchObject({
			AudioLanguagePreference: 'fre',
			PlayDefaultAudioTrack: true,
			EnableNextEpisodeAutoPlay: false
		});
		expect(state.displayPosts[0]).toMatchObject({
			CustomPrefs: { skipForwardLength: '15000' }
		});
		expect(localStorage.getItem(`${USER_ID}-skipForwardLength`)).toBe('15000');
		expect(localStorage.getItem(`${USER_ID}-enableCinemaMode`)).toBe('false');
	});
});

describe('page de préférences de sous-titres', () => {
	function installSubtitles() {
		const state = { displayPosts: [] as unknown[], configurationPosts: [] as UserConfiguration[] };
		const current = user({ Configuration: configuration() });

		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Configuration`, async ({ request }) => {
				state.configurationPosts.push((await request.json()) as UserConfiguration);
				return new HttpResponse(null, { status: 204 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () =>
				HttpResponse.json([{ ThreeLetterISOLanguageName: 'fre', DisplayName: 'Français' }])
			)
		);

		return state;
	}

	it('rend un serveur neuf aux cultures dupliquées sans planter', async () => {
		const current = realUser(USER_ID);
		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.get(`${JELLYFIN_ORIGIN}/Localization/Cultures`, () => HttpResponse.json(realCultures))
		);

		const { findByTestId, findByLabelText } = await renderWithProviders(
			SubtitlePreferencesPage,
			{ props: { resolution: resolution('#/mypreferencessubtitles'), client: createClient() } }
		);

		await findByTestId('subtitle-preferences-page');
		const language = (await findByLabelText(
			'Langue de sous-titrage préférée'
		)) as HTMLSelectElement;
		expect(language.querySelectorAll('option[value="zho"]')).toHaveLength(1);
		expect(language.querySelectorAll('option[value="por"]')).toHaveLength(1);
		expect(language.querySelectorAll('option[value="spa"]')).toHaveLength(1);
		expect(language.value).toBe('');
	});

	it('reprend les défauts et enregistre langue, mode et apparence', async () => {
		const state = installSubtitles();
		const { findByTestId, findByLabelText, getByRole } = await renderWithProviders(
			SubtitlePreferencesPage,
			{ props: { resolution: resolution('#/mypreferencessubtitles'), client: createClient() } }
		);

		await findByTestId('subtitle-preferences-page');
		expect(
			((await findByLabelText('Langue de sous-titrage préférée')) as HTMLSelectElement).value
		).toBe('');
		expect(((await findByLabelText('Mode des sous-titres')) as HTMLSelectElement).value).toBe(
			'Default'
		);
		expect(((await findByLabelText('Style des sous-titres')) as HTMLSelectElement).value).toBe(
			'Auto'
		);
		expect(((await findByLabelText('Taille du texte')) as HTMLSelectElement).value).toBe('');
		expect(((await findByLabelText('Couleur du texte')) as HTMLInputElement).value).toBe('#ffffff');

		await fireEvent.change(await findByLabelText('Langue de sous-titrage préférée'), {
			target: { value: 'fre' }
		});
		await fireEvent.change(await findByLabelText('Mode des sous-titres'), {
			target: { value: 'Smart' }
		});
		await fireEvent.change(await findByLabelText('Style des sous-titres'), {
			target: { value: 'Custom' }
		});
		await fireEvent.change(await findByLabelText('Taille du texte'), {
			target: { value: 'large' }
		});
		await fireEvent.input(await findByLabelText('Couleur du texte'), {
			target: { value: '#ffff00' }
		});
		await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.configurationPosts).toHaveLength(1));
		expect(state.configurationPosts[0]).toMatchObject({
			SubtitleLanguagePreference: 'fre',
			SubtitleMode: 'Smart'
		});
		expect(state.displayPosts).toEqual([]);

		const appearance = JSON.parse(
			localStorage.getItem(`${USER_ID}-localplayersubtitleappearance3`) ?? '{}'
		);
		expect(appearance).toMatchObject({
			subtitleStyling: 'Custom',
			textSize: 'large',
			textColor: '#ffff00'
		});
	});
});

describe('page de préférences d’accueil', () => {
	function installHome() {
		const state = { displayPosts: [] as unknown[], configurationPosts: [] as UserConfiguration[] };
		const current = user({ Configuration: configuration() });

		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.get(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, () =>
				HttpResponse.json({ Id: 'usersettings', CustomPrefs: {} })
			),
			http.post(`${JELLYFIN_ORIGIN}/DisplayPreferences/usersettings`, async ({ request }) => {
				state.displayPosts.push(await request.json());
				return new HttpResponse(null, { status: 204 });
			}),
			http.post(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/Configuration`, async ({ request }) => {
				state.configurationPosts.push((await request.json()) as UserConfiguration);
				return new HttpResponse(null, { status: 204 });
			}),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}/GroupingOptions`, () =>
				HttpResponse.json([{ Id: 'boxsets', Name: 'Collections' }])
			),
			http.get(`${JELLYFIN_ORIGIN}/UserViews`, () =>
				HttpResponse.json({
					Items: [
						{ Id: 'movies', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies' },
						{ Id: 'shows', Name: 'Séries', Type: 'CollectionFolder', CollectionType: 'tvshows' },
						{ Id: 'boxsets', Name: 'Collections', Type: 'CollectionFolder', CollectionType: 'boxsets' }
					],
					TotalRecordCount: 3
				})
			)
		);

		return state;
	}

	it('reprend les sections par défaut, l’ordre, les exclusions et les groupes', async () => {
		const state = installHome();
		const { findByTestId, findByLabelText, getByRole } = await renderWithProviders(
			HomePreferencesPage,
			{ props: { resolution: resolution('#/mypreferenceshome'), client: createClient() } }
		);

		await findByTestId('home-preferences-page');
		expect(
			((await findByLabelText("Section 1 de l'accueil")) as HTMLSelectElement).value
		).toBe('');
		expect(
			((await findByLabelText("Section 2 de l'accueil")) as HTMLSelectElement).value
		).toBe('');
		expect(
			((await findByLabelText("Masquer le contenu déjà vu dans 'Ajouts récents'")) as HTMLInputElement)
				.checked
		).toBe(false);

		await fireEvent.change(await findByLabelText("Section 1 de l'accueil"), {
			target: { value: 'none' }
		});
		await fireEvent.click(
			await findByLabelText("Masquer le contenu déjà vu dans 'Ajouts récents'")
		);
		await fireEvent.click(getByRole('button', { name: 'Monter Séries' }));

		const films = getByRole('heading', { level: 2, name: 'Films' }).closest('section');
		if (!films) throw new Error('section Films introuvable');
		await fireEvent.click(
			within(films).getByLabelText(
				"Afficher dans les sections de l’écran d’accueil telles que 'Ajouts récents' et 'Reprendre le visionnage'"
			)
		);
		await fireEvent.click(getByRole('checkbox', { name: 'Collections' }));

		await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

		await waitFor(() => expect(state.configurationPosts).toHaveLength(1));
		expect(state.configurationPosts[0]).toMatchObject({
			HidePlayedInLatest: true,
			OrderedViews: ['shows', 'movies', 'boxsets'],
			LatestItemsExcludes: ['movies'],
			GroupedFolders: ['boxsets']
		});
		expect(state.displayPosts).toHaveLength(1);
		expect(state.displayPosts[0]).toMatchObject({
			CustomPrefs: { homesection0: 'none' }
		});
		expect(localStorage.getItem(`${USER_ID}-homesection0`)).toBe('none');
	});
});

describe('page de préférences de contrôle', () => {
	it('enregistre la manette en portée application, sans appel serveur', async () => {
		const { findByTestId, findByLabelText, getByRole, queryByLabelText } =
			await renderWithProviders(ControlsPreferencesPage, {
				props: { resolution: resolution('#/mypreferencescontrols') }
			});

		await findByTestId('controls-preferences-page');
		expect(queryByLabelText('Activer le défilement fluide')).toBeNull();

		await fireEvent.click(await findByLabelText('Activer la manette de jeu'));
		await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

		expect(localStorage.getItem('enableGamepad')).toBe('true');
		expect(localStorage.getItem(`${USER_ID}-enableGamepad`)).toBeNull();
	});

	it('affiche le défilement fluide uniquement en layout TV', async () => {
		const original = window.innerWidth;
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1920 });

		try {
			const { findByTestId, findByLabelText, getByRole } = await renderWithProviders(
				ControlsPreferencesPage,
				{ props: { resolution: resolution('#/mypreferencescontrols') } }
			);

			await findByTestId('controls-preferences-page');
			await fireEvent.click(await findByLabelText('Activer le défilement fluide'));
			await fireEvent.click(getByRole('button', { name: 'Sauvegarder' }));

			expect(localStorage.getItem('enableSmoothScroll')).toBe('true');
		} finally {
			Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: original });
		}
	});
});

describe('menu des préférences', () => {
	function installMenu() {
		const current = user();
		server.use(
			jellyfinHandlers.currentUser(current),
			http.get(`${JELLYFIN_ORIGIN}/Users/${USER_ID}`, () => HttpResponse.json(current)),
			http.get(`${JELLYFIN_ORIGIN}/QuickConnect/Enabled`, () => HttpResponse.json(true))
		);
	}

	it('liste profil, QuickConnect et les cinq pages de préférences', async () => {
		installMenu();
		const { findByTestId, findByRole } = await renderWithProviders(PreferencesMenuPage, {
			props: { resolution: resolution('#/mypreferencesmenu'), client: createClient() }
		});

		await findByTestId('preferences-menu-page');

		const expected = [
			['Profil', `#/userprofile?userId=${USER_ID}`],
			['Connexion rapide', `#/quickconnect?userId=${USER_ID}`],
			['Affichage', `#/mypreferencesdisplay?userId=${USER_ID}`],
			['Accueil', `#/mypreferenceshome?userId=${USER_ID}`],
			['Lecture', `#/mypreferencesplayback?userId=${USER_ID}`],
			['Sous-titres', `#/mypreferencessubtitles?userId=${USER_ID}`],
			['Contrôles', `#/mypreferencescontrols?userId=${USER_ID}`]
		] as const;

		for (const [name, href] of expected) {
			expect(await findByRole('link', { name })).toHaveAttribute('href', href);
		}
	});
});

describe('options de culture', () => {
	it('déduplique les codes renvoyés plusieurs fois par le serveur', async () => {
		const { cultureOptions } = await import('#lib/preferences/model.js');
		const options = cultureOptions(realCultures);

		expect(options.map((option) => option.value)).toEqual(['zho', 'por', 'spa']);
		expect(options[0]).toEqual({ value: 'zho', label: 'Chinese' });
	});

	it('ignore les codes vides qui écraseraient « Toute langue »', async () => {
		const { cultureOptions } = await import('#lib/preferences/model.js');
		const options = cultureOptions([
			{ ThreeLetterISOLanguageName: '', DisplayName: 'Inconnu' },
			{ ThreeLetterISOLanguageName: 'fre', DisplayName: 'Français' }
		]);

		expect(options).toEqual([{ value: 'fre', label: 'Français' }]);
	});
});
