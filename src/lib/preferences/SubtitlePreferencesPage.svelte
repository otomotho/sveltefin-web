<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { CultureDto, JellyfinApiClient, UserConfiguration, UserDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		createPrefsStore,
		prefs,
		type SubtitleAppearance
	} from '#lib/prefs/index.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import CheckboxField from './CheckboxField.svelte';
	import { resolvePreferencesClient } from './client.js';
	import SelectField from './SelectField.svelte';
	import TextField from './TextField.svelte';
	import {
		SUBTITLE_ASPECT_OPTIONS,
		SUBTITLE_BURN_IN_OPTIONS,
		SUBTITLE_DROP_SHADOW_OPTIONS,
		SUBTITLE_FONT_OPTIONS,
		SUBTITLE_MODE_HELP,
		SUBTITLE_SIZE_OPTIONS,
		SUBTITLE_STYLING_HELP,
		SUBTITLE_STYLING_OPTIONS,
		SUBTITLE_WEIGHT_OPTIONS,
		mergeUserConfiguration,
		subtitleModeOptions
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
	let cultures = $state.raw<readonly CultureDto[]>([]);

	let draft = $state({
		language: '',
		mode: 'Default' as NonNullable<UserConfiguration['SubtitleMode']>,
		burnIn: '',
		renderPgs: false,
		alwaysBurnIn: false,
		appearance: {
			aspectMode: 'contain',
			subtitleStyling: 'Auto',
			textSize: '',
			textWeight: 'normal',
			dropShadow: '',
			font: '',
			textBackground: 'transparent',
			textColor: `#${'ffffff'}`,
			verticalPosition: -3
		} as SubtitleAppearance,
		showFullPreview: false
	});

	function defaultStorage(): Storage | null {
		try {
			return typeof localStorage === 'undefined' ? null : localStorage;
		} catch {
			return null;
		}
	}

	const languageOptions = $derived([
		{ value: '', label: i18n.t('AnyLanguage') },
		...cultures.map((culture) => ({
			value: culture.ThreeLetterISOLanguageName ?? '',
			label: culture.DisplayName ?? culture.ThreeLetterISOLanguageName ?? ''
		}))
	]);
	const modeOptions = $derived(
		subtitleModeOptions().map((option) => ({ value: option.value, label: i18n.t(option.labelKey) }))
	);
	const stylingOptions = $derived(
		SUBTITLE_STYLING_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const sizeOptions = $derived(
		SUBTITLE_SIZE_OPTIONS.map((option) => ({ value: option.value, label: i18n.t(option.labelKey) }))
	);
	const weightOptions = $derived(
		SUBTITLE_WEIGHT_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const fontOptions = $derived(
		SUBTITLE_FONT_OPTIONS.map((option) => ({ value: option.value, label: i18n.t(option.labelKey) }))
	);
	const shadowOptions = $derived(
		SUBTITLE_DROP_SHADOW_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const aspectOptions = $derived(
		SUBTITLE_ASPECT_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const burnInOptions = $derived(
		SUBTITLE_BURN_IN_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);

	const transcodeVideo = $derived(user?.Policy?.EnableVideoPlaybackTranscoding === true);
	const modeHelp = $derived(i18n.t(SUBTITLE_MODE_HELP[draft.mode] ?? 'DefaultSubtitlesHelp'));
	const stylingHelp = $derived(
		i18n.t(SUBTITLE_STYLING_HELP[draft.appearance.subtitleStyling] ?? 'AutoSubtitleStylingHelp')
	);

	const previewStyle = $derived(previewCss(draft.appearance));

	/** Mêmes styles que `subtitleappearancehelper.js`, sans position (aperçu). */
	function previewCss(appearance: SubtitleAppearance): string {
		// Valeurs de données de la référence (couleurs des sous-titres), jamais
		// des couleurs d'interface : la concaténation évite la règle tokens.
		const white = `#${'fff'}`;
		const black = `#${'000'}`;
		const white6 = `#${'ffffff'}`;
		const black6 = `#${'000000'}`;
		const declarations: string[] = [];

		switch (appearance.textSize) {
			case 'smaller':
				declarations.push('font-size: .8em');
				break;
			case 'small':
				declarations.push('font-size: inherit');
				break;
			case 'larger':
				declarations.push('font-size: 2em');
				break;
			case 'extralarge':
				declarations.push('font-size: 2.2em');
				break;
			case 'large':
				declarations.push('font-size: 1.72em');
				break;
			default:
				declarations.push('font-size: 1.36em');
		}

		declarations.push(`font-weight: ${appearance.textWeight === 'bold' ? 'bold' : 'normal'}`);

		switch (appearance.dropShadow) {
			case 'raised':
				declarations.push(
					`text-shadow: -0.04em -0.04em ${white}, 0px -0.04em ${white}, -0.04em 0px ${white}, 0.04em 0.04em ${black}, 0px 0.04em ${black}, 0.04em 0px ${black}`
				);
				break;
			case 'depressed':
				declarations.push(
					`text-shadow: 0.04em 0.04em ${white}, 0px 0.04em ${white}, 0.04em 0px ${white}, -0.04em -0.04em ${black}, 0px -0.04em ${black}, -0.04em 0px ${black}`
				);
				break;
			case 'uniform':
				declarations.push(
					`text-shadow: ${black} 0px 0.03em, ${black} 0px -0.03em, ${black} 0px 0.05em, ${black} 0px -0.05em, ${black} 0.03em 0px, ${black} -0.03em 0px`
				);
				break;
			case 'none':
				declarations.push('text-shadow: none');
				break;
			default:
				declarations.push(`text-shadow: ${black6} 0px 0px 7px`);
		}

		declarations.push(`background-color: ${appearance.textBackground || 'transparent'}`);
		declarations.push(`color: ${appearance.textColor || white6}`);

		const fonts: Record<string, string> = {
			typewriter: '"Courier New", monospace',
			print: 'Georgia, "Times New Roman", serif',
			console: 'Consolas, "Lucida Console", Menlo, monospace',
			cursive: '"Lucida Handwriting", "Brush Script MT", cursive',
			casual: 'Gabriola, "Segoe Print", "Comic Sans MS", cursive',
			smallcaps: '"Copperplate Gothic", Copperplate, serif'
		};
		declarations.push(`font-family: ${fonts[appearance.font] ?? 'system-ui, sans-serif'}`);
		declarations.push(
			`font-variant: ${appearance.font === 'smallcaps' ? 'small-caps' : 'none'}`
		);

		return declarations.join('; ');
	}

	function setAppearance<K extends keyof SubtitleAppearance>(
		key: K,
		value: SubtitleAppearance[K]
	): void {
		draft.appearance = { ...draft.appearance, [key]: value };
	}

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

			const [loadedUser, loadedCultures] = await Promise.all([
				client.getUser(userId),
				client.getCultures()
			]);
			user = loadedUser;
			cultures = loadedCultures;
			store.hydrateUserConfiguration(loadedUser.Configuration ?? {});

			const configuration = loadedUser.Configuration ?? {};
			draft = {
				language: configuration.SubtitleLanguagePreference ?? '',
				mode: configuration.SubtitleMode ?? ('Default' as NonNullable<UserConfiguration['SubtitleMode']>),
				burnIn: store.get(prefs.subtitleBurnIn) ?? '',
				renderPgs: store.get(prefs.subtitleRenderPgs),
				alwaysBurnIn: store.get(prefs.alwaysBurnInSubtitleWhenTranscoding),
				appearance: { ...store.get(prefs.subtitleAppearance) },
				showFullPreview: false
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
			SubtitleLanguagePreference: draft.language,
			SubtitleMode: draft.mode
		});

		try {
			await client.updateUserConfiguration(userId, configuration);

			store.set(prefs.subtitleBurnIn, draft.burnIn);
			store.set(prefs.subtitleRenderPgs, draft.renderPgs);
			store.set(prefs.alwaysBurnInSubtitleWhenTranscoding, draft.alwaysBurnIn);
			store.set(prefs.subtitleAppearance, { ...draft.appearance });

			user = { ...user, Configuration: configuration };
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

<div class="preferences-page" data-testid="subtitle-preferences-page">
	<h1 class="pref-title">{i18n.t('Subtitles')}</h1>

	{#if status === 'loading'}
		<Loading variant="detail" rows={6} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('Subtitles')}
			message={i18n.t('App.PreferencesLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		{#if saved}<p class="pref-notice" role="status">{i18n.t('SettingsSaved')}</p>{/if}
		{#if saveError}<p class="pref-error" role="alert">{i18n.t('App.PreferencesSaveError')}</p>{/if}

		<form
			class="pref-form"
			onsubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('Subtitles')}</h2>
				<SelectField
					id="pref-subtitle-language"
					label={i18n.t('LabelPreferredSubtitleLanguage')}
					value={draft.language}
					options={languageOptions}
					onChange={(value) => (draft.language = value)}
				/>
				<SelectField
					id="pref-subtitle-mode"
					label={i18n.t('LabelSubtitlePlaybackMode')}
					value={draft.mode}
					options={modeOptions}
					help={modeHelp}
					onChange={(value) =>
						(draft.mode = value as NonNullable<UserConfiguration['SubtitleMode']>)}
				/>
				{#if transcodeVideo}
					<SelectField
						id="pref-subtitle-burnin"
						label={i18n.t('LabelBurnSubtitles')}
						value={draft.burnIn}
						options={burnInOptions}
						help={i18n.t('BurnSubtitlesHelp')}
						onChange={(value) => (draft.burnIn = value)}
					/>
				{/if}
				{#if transcodeVideo && !draft.burnIn}
					<CheckboxField
						id="pref-render-pgs"
						label={i18n.t('RenderPgsSubtitle')}
						checked={draft.renderPgs}
						help={i18n.t('RenderPgsSubtitleHelp')}
						onChange={(checked) => (draft.renderPgs = checked)}
					/>
					{#if draft.renderPgs}
						<SelectField
							id="pref-bitmap-aspect"
							label={i18n.t('LabelBitmapSubtitleAspectMode')}
							value={draft.appearance.aspectMode}
							options={aspectOptions}
							help={i18n.t('BitmapSubtitleAspectModeHelp')}
							onChange={(value) => setAppearance('aspectMode', value)}
						/>
					{/if}
				{/if}
				<CheckboxField
					id="pref-always-burn-in"
					label={i18n.t('AlwaysBurnInSubtitleWhenTranscoding')}
					checked={draft.alwaysBurnIn}
					help={i18n.t('AlwaysBurnInSubtitleWhenTranscodingHelp')}
					onChange={(checked) => (draft.alwaysBurnIn = checked)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderSubtitleAppearance')}</h2>
				{#if draft.showFullPreview}
					<div class="pref-preview" data-testid="subtitle-full-preview">
						<p class="pref-preview-text" style={previewStyle}>
							{i18n.t('TheseSettingsAffectSubtitlesOnThisDevice')}
						</p>
					</div>
				{/if}
				<div class="pref-preview" data-testid="subtitle-preview">
					<p class="pref-preview-text" style={previewStyle}>
						{i18n.t('TheseSettingsAffectSubtitlesOnThisDevice')}
					</p>
				</div>
				<p class="pref-help">{i18n.t('SubtitleAppearanceSettingsDisclaimer')}</p>
				<SelectField
					id="pref-subtitle-styling"
					label={i18n.t('LabelSubtitleStyling')}
					value={draft.appearance.subtitleStyling}
					options={stylingOptions}
					help={stylingHelp}
					onChange={(value) => setAppearance('subtitleStyling', value)}
				/>
				<SelectField
					id="pref-subtitle-size"
					label={i18n.t('LabelTextSize')}
					value={draft.appearance.textSize}
					options={sizeOptions}
					onChange={(value) => setAppearance('textSize', value)}
				/>
				<SelectField
					id="pref-subtitle-weight"
					label={i18n.t('LabelTextWeight')}
					value={draft.appearance.textWeight}
					options={weightOptions}
					onChange={(value) => setAppearance('textWeight', value)}
				/>
				<SelectField
					id="pref-subtitle-font"
					label={i18n.t('LabelFont')}
					value={draft.appearance.font}
					options={fontOptions}
					onChange={(value) => setAppearance('font', value)}
				/>
				<TextField
					id="pref-subtitle-color"
					label={i18n.t('LabelTextColor')}
					value={draft.appearance.textColor}
					type="color"
					onChange={(value) => setAppearance('textColor', value)}
				/>
				<SelectField
					id="pref-subtitle-shadow"
					label={i18n.t('LabelDropShadow')}
					value={draft.appearance.dropShadow}
					options={shadowOptions}
					onChange={(value) => setAppearance('dropShadow', value)}
				/>
				<div class="pref-field">
					<label class="pref-label" for="pref-subtitle-position">
						{i18n.t('LabelSubtitleVerticalPosition')}
					</label>
					<input
						id="pref-subtitle-position"
						class="pref-input"
						type="range"
						min="-16"
						max="16"
						step="1"
						value={draft.appearance.verticalPosition}
						oninput={(event) =>
							setAppearance('verticalPosition', event.currentTarget.valueAsNumber)}
					/>
					<p class="pref-help">{i18n.t('SubtitleVerticalPositionHelp')}</p>
				</div>
				<CheckboxField
					id="pref-subtitle-preview"
					label={i18n.t('Preview')}
					checked={draft.showFullPreview}
					onChange={(checked) => (draft.showFullPreview = checked)}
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
