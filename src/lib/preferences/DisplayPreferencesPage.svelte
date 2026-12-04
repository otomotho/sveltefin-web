<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- pages hash de la référence */
	import { onMount, untrack } from 'svelte';

	import type { DisplayPreferencesDto, JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { createPrefsStore, prefs } from '#lib/prefs/index.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import {
		DEFAULT_THEME_ID,
		THEMES,
		applyTheme,
		persistTheme,
		readTheme,
		type ThemeId
	} from '#lib/theme.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import CheckboxField from './CheckboxField.svelte';
	import { resolvePreferencesClient } from './client.js';
	import NumberField from './NumberField.svelte';
	import SelectField from './SelectField.svelte';
	import TextField from './TextField.svelte';
	import {
		DATE_LOCALE_OPTIONS,
		LANGUAGE_LABELS,
		LANGUAGE_OPTIONS,
		LAYOUT_OPTIONS,
		mergeCustomPrefs,
		mergeUserConfiguration
	} from './model.js';
	import './preferences.css';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolvePreferencesClient(clientProp));
	let userId = untrack(() => {
		const query = resolution.query.userId;
		return typeof query === 'string' && query.length > 0
			? query
			: (getSessionStore().currentUser?.id ?? '');
	});
	const store = untrack(() =>
		createPrefsStore({ storage: defaultStorage(), userId: userId || null })
	);

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);
	let user = $state.raw<UserDto | null>(null);
	let displayPrefs = $state.raw<DisplayPreferencesDto | null>(null);

	let draft = $state({
		language: '',
		dateTimeLocale: '',
		layout: '',
		theme: DEFAULT_THEME_ID as ThemeId,
		disableCustomCss: false,
		customCss: '',
		dashboardTheme: '',
		screensaver: 'none',
		backdropScreensaverInterval: 5,
		slideshowInterval: 5,
		screensaverTime: 180,
		fastFadein: true,
		blurhash: true,
		libraryPageSize: 100,
		backdrops: false,
		themeSongs: false,
		themeVideos: false,
		displayMissingEpisodes: false,
		maxDaysForNextUp: 365,
		enableRewatchingInNextUp: false,
		useEpisodeImages: false,
		detailsBanner: true
	});

	function defaultStorage(): Storage | null {
		try {
			return typeof localStorage === 'undefined' ? null : localStorage;
		} catch {
			return null;
		}
	}

	function readLanguage(): string {
		try {
			return localStorage.getItem('language') ?? '';
		} catch {
			return '';
		}
	}

	const languageOptions = $derived([
		{ value: '', label: i18n.t('Auto') },
		...LANGUAGE_OPTIONS.map((value) => ({ value, label: LANGUAGE_LABELS[value] ?? value }))
	]);
	const dateLocaleOptions = $derived([
		{ value: '', label: i18n.t('Auto') },
		...DATE_LOCALE_OPTIONS.map((value) => ({ value, label: LANGUAGE_LABELS[value] ?? value }))
	]);
	const layoutOptions = $derived(
		LAYOUT_OPTIONS.map((option) => ({ value: option.value, label: i18n.t(option.labelKey) }))
	);
	const themeOptions = $derived(THEMES.map((theme) => ({ value: theme.id, label: theme.name })));
	const screensaverOptions = $derived([
		{ value: 'none', label: i18n.t('None') },
		{ value: 'backdrop', label: i18n.t('Backdrops') }
	]);

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		saved = false;
		saveError = false;

		try {
			if (!userId) {
				const current = await client.getCurrentUser();
				userId = current.Id ?? '';
				if (userId) store.setUser(userId);
			}

			const [loadedUser, loadedDisplay] = await Promise.all([
				client.getUser(userId),
				client.getDisplayPreferences(userId)
			]);
			user = loadedUser;
			displayPrefs = loadedDisplay;

			store.hydrateCustomPrefs(loadedDisplay.CustomPrefs ?? {});
			store.hydrateUserConfiguration(loadedUser.Configuration ?? {});

			const configuration = loadedUser.Configuration ?? {};
			draft = {
				language: readLanguage(),
				dateTimeLocale: store.get(prefs.dateTimeLocale) ?? '',
				layout: store.get(prefs.layout) ?? '',
				theme: readTheme(),
				disableCustomCss: store.get(prefs.disableCustomCss),
				customCss: store.get(prefs.customCss) ?? '',
				dashboardTheme: store.get(prefs.dashboardTheme) ?? DEFAULT_THEME_ID,
				screensaver: store.get(prefs.screensaver) ?? 'none',
				backdropScreensaverInterval: store.get(prefs.backdropScreensaverInterval),
				slideshowInterval: store.get(prefs.slideshowInterval),
				screensaverTime: store.get(prefs.screensaverTime),
				fastFadein: store.get(prefs.fastFadein),
				blurhash: store.get(prefs.blurhash),
				libraryPageSize: store.get(prefs.libraryPageSize),
				backdrops: store.get(prefs.backdrops),
				themeSongs: store.get(prefs.themeSongs),
				themeVideos: store.get(prefs.themeVideos),
				displayMissingEpisodes: configuration.DisplayMissingEpisodes === true,
				maxDaysForNextUp: store.get(prefs.maxDaysForNextUp),
				enableRewatchingInNextUp: store.get(prefs.enableRewatchingInNextUp),
				useEpisodeImages: store.get(prefs.useEpisodeImagesInNextUpAndResume),
				detailsBanner: store.get(prefs.detailsBanner)
			};
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(): Promise<void> {
		if (!client || !userId || !user || saving) return;

		saving = true;
		saved = false;
		saveError = false;

		const configuration = mergeUserConfiguration(user.Configuration, {
			DisplayMissingEpisodes: draft.displayMissingEpisodes
		});

		try {
			const requests: Promise<unknown>[] = [
				client.updateUserConfiguration(userId, configuration)
			];

			const customChanges: Record<string, string> = {};
			if (
				user.Policy?.IsAdministrator &&
				draft.dashboardTheme !== (store.get(prefs.dashboardTheme) ?? DEFAULT_THEME_ID)
			) {
				customChanges.dashboardTheme = draft.dashboardTheme;
			}
			if (draft.useEpisodeImages !== store.get(prefs.useEpisodeImagesInNextUpAndResume)) {
				customChanges.useEpisodeImagesInNextUpAndResume = String(draft.useEpisodeImages);
			}
			const custom = mergeCustomPrefs(displayPrefs?.CustomPrefs, customChanges);
			if (custom.changed && displayPrefs) {
				requests.push(
					client.updateDisplayPreferences(userId, {
						...displayPrefs,
						CustomPrefs: custom.next
					})
				);
			}

			// Écritures locales (une seule par clé), comme `userSettings.set`.
			store.set(prefs.dateTimeLocale, draft.dateTimeLocale);
			store.set(prefs.layout, draft.layout);
			store.set(prefs.disableCustomCss, draft.disableCustomCss);
			store.set(prefs.customCss, draft.customCss || null);
			store.set(prefs.themeSongs, draft.themeSongs);
			store.set(prefs.themeVideos, draft.themeVideos);
			store.set(prefs.screensaver, draft.screensaver);
			store.set(prefs.backdropScreensaverInterval, draft.backdropScreensaverInterval);
			store.set(prefs.slideshowInterval, draft.slideshowInterval);
			store.set(prefs.screensaverTime, draft.screensaverTime);
			store.set(prefs.fastFadein, draft.fastFadein);
			store.set(prefs.blurhash, draft.blurhash);
			store.set(prefs.libraryPageSize, draft.libraryPageSize);
			store.set(prefs.backdrops, draft.backdrops);
			store.set(prefs.maxDaysForNextUp, draft.maxDaysForNextUp);
			store.set(prefs.enableRewatchingInNextUp, draft.enableRewatchingInNextUp);
			store.set(prefs.useEpisodeImagesInNextUpAndResume, draft.useEpisodeImages);
			store.set(prefs.detailsBanner, draft.detailsBanner);

			// Le thème et la langue changent immédiatement, comme la référence
			// (`skinManager.setTheme` et l'événement `LANGUAGE_CHANGE`).
			applyTheme(draft.theme);
			persistTheme(draft.theme);
			if (draft.language) await i18n.setLocale(draft.language);
			else {
				try {
					localStorage.setItem('language', '');
				} catch {
					// Stockage indisponible : la locale de session reste valable.
				}
				await i18n.init({ preference: '' });
			}

			await Promise.all(requests);
			user = { ...user, Configuration: configuration };
			displayPrefs = displayPrefs
				? { ...displayPrefs, CustomPrefs: custom.next }
				: displayPrefs;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		void load();
	});
</script>

<div class="preferences-page" data-testid="display-preferences-page">
	<h1 class="pref-title">{i18n.t('Display')}</h1>

	{#if status === 'loading'}
		<Loading variant="detail" rows={6} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('Display')}
			message={i18n.t('App.PreferencesLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		{#if saved}
			<p class="pref-notice" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if saveError}
			<p class="pref-error" role="alert">{i18n.t('App.PreferencesSaveError')}</p>
		{/if}

		<form
			class="pref-form"
			onsubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('Localization')}</h2>
				<SelectField
					id="pref-language"
					label={i18n.t('LabelDisplayLanguage')}
					value={draft.language}
					options={languageOptions}
					help={i18n.t('LabelDisplayLanguageHelp')}
					onChange={(value) => (draft.language = value)}
				/>
				<SelectField
					id="pref-datetime-locale"
					label={i18n.t('LabelDateTimeLocale')}
					value={draft.dateTimeLocale}
					options={dateLocaleOptions}
					onChange={(value) => (draft.dateTimeLocale = value)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('Display')}</h2>
				<SelectField
					id="pref-layout"
					label={i18n.t('LabelDisplayMode')}
					value={draft.layout}
					options={layoutOptions}
					help={`${i18n.t('DisplayModeHelp')} ${i18n.t('LabelPleaseRestart')}`}
					onChange={(value) => (draft.layout = value)}
				/>
				<SelectField
					id="pref-theme"
					label={i18n.t('LabelTheme')}
					value={draft.theme}
					options={themeOptions}
					onChange={(value) => (draft.theme = value as ThemeId)}
				/>
				<CheckboxField
					id="pref-disable-custom-css"
					label={i18n.t('DisableCustomCss')}
					checked={draft.disableCustomCss}
					help={i18n.t('LabelDisableCustomCss')}
					onChange={(checked) => (draft.disableCustomCss = checked)}
				/>
				<TextField
					id="pref-custom-css"
					label={i18n.t('LabelCustomCss')}
					value={draft.customCss}
					help={i18n.t('LabelLocalCustomCss')}
					multiline
					mono
					onChange={(value) => (draft.customCss = value)}
				/>
				{#if user?.Policy?.IsAdministrator}
					<SelectField
						id="pref-dashboard-theme"
						label={i18n.t('LabelDashboardTheme')}
						value={draft.dashboardTheme}
						options={themeOptions}
						onChange={(value) => (draft.dashboardTheme = value)}
					/>
				{/if}
				<SelectField
					id="pref-screensaver"
					label={i18n.t('LabelScreensaver')}
					value={draft.screensaver}
					options={screensaverOptions}
					onChange={(value) => (draft.screensaver = value)}
				/>
				<NumberField
					id="pref-screensaver-time"
					label={i18n.t('LabelScreensaverTime')}
					value={draft.screensaverTime}
					min={1}
					max={86400}
					help={i18n.t('LabelScreensaverTimeHelp')}
					onChange={(value) => (draft.screensaverTime = value)}
				/>
				<NumberField
					id="pref-backdrop-interval"
					label={i18n.t('LabelBackdropScreensaverInterval')}
					value={draft.backdropScreensaverInterval}
					min={1}
					max={3600}
					help={i18n.t('LabelBackdropScreensaverIntervalHelp')}
					onChange={(value) => (draft.backdropScreensaverInterval = value)}
				/>
				<NumberField
					id="pref-slideshow-interval"
					label={i18n.t('LabelSlideshowInterval')}
					value={draft.slideshowInterval}
					min={1}
					max={3600}
					help={i18n.t('LabelSlideshowIntervalHelp')}
					onChange={(value) => (draft.slideshowInterval = value)}
				/>
				<CheckboxField
					id="pref-fast-fadein"
					label={i18n.t('EnableFasterAnimations')}
					checked={draft.fastFadein}
					help={i18n.t('EnableFasterAnimationsHelp')}
					onChange={(checked) => (draft.fastFadein = checked)}
				/>
				<CheckboxField
					id="pref-blurhash"
					label={i18n.t('EnableBlurHash')}
					checked={draft.blurhash}
					help={i18n.t('EnableBlurHashHelp')}
					onChange={(checked) => (draft.blurhash = checked)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderLibraries')}</h2>
				<NumberField
					id="pref-library-page-size"
					label={i18n.t('LabelLibraryPageSize')}
					value={draft.libraryPageSize}
					min={0}
					max={1000}
					help={i18n.t('LabelLibraryPageSizeHelp')}
					onChange={(value) => (draft.libraryPageSize = value)}
				/>
				<CheckboxField
					id="pref-backdrops"
					label={i18n.t('Backdrops')}
					checked={draft.backdrops}
					help={i18n.t('EnableBackdropsHelp')}
					onChange={(checked) => (draft.backdrops = checked)}
				/>
				<CheckboxField
					id="pref-theme-songs"
					label={i18n.t('ThemeSongs')}
					checked={draft.themeSongs}
					help={i18n.t('EnableThemeSongsHelp')}
					onChange={(checked) => (draft.themeSongs = checked)}
				/>
				<CheckboxField
					id="pref-theme-videos"
					label={i18n.t('ThemeVideos')}
					checked={draft.themeVideos}
					help={i18n.t('EnableThemeVideosHelp')}
					onChange={(checked) => (draft.themeVideos = checked)}
				/>
				<CheckboxField
					id="pref-display-missing-episodes"
					label={i18n.t('DisplayMissingEpisodesWithinSeasons')}
					checked={draft.displayMissingEpisodes}
					help={i18n.t('DisplayMissingEpisodesWithinSeasonsHelp')}
					onChange={(checked) => (draft.displayMissingEpisodes = checked)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('NextUp')}</h2>
				<NumberField
					id="pref-max-days-next-up"
					label={i18n.t('LabelMaxDaysForNextUp')}
					value={draft.maxDaysForNextUp}
					min={0}
					max={1000}
					help={i18n.t('LabelMaxDaysForNextUpHelp')}
					onChange={(value) => (draft.maxDaysForNextUp = value)}
				/>
				<CheckboxField
					id="pref-rewatching-next-up"
					label={i18n.t('EnableRewatchingNextUp')}
					checked={draft.enableRewatchingInNextUp}
					help={i18n.t('EnableRewatchingNextUpHelp')}
					onChange={(checked) => (draft.enableRewatchingInNextUp = checked)}
				/>
				<CheckboxField
					id="pref-episode-images"
					label={i18n.t('UseEpisodeImagesInNextUp')}
					checked={draft.useEpisodeImages}
					help={i18n.t('UseEpisodeImagesInNextUpHelp')}
					onChange={(checked) => (draft.useEpisodeImages = checked)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('ItemDetails')}</h2>
				<CheckboxField
					id="pref-details-banner"
					label={i18n.t('EnableDetailsBanner')}
					checked={draft.detailsBanner}
					help={i18n.t('EnableDetailsBannerHelp')}
					onChange={(checked) => (draft.detailsBanner = checked)}
				/>
			</section>

			<div class="pref-actions">
				<button class="pref-button primary" type="submit" disabled={saving}>
					{i18n.t('Save')}
				</button>
			</div>
		</form>
	{/if}
</div>
