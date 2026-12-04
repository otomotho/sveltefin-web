<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		CultureDto,
		DisplayPreferencesDto,
		JellyfinApiClient,
		SystemInfo,
		UserDto
	} from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		STILL_WATCHING_CONFIGURATION,
		type StillWatchingOption
	} from '#lib/playback/index.js';
	import {
		automaticBitratePref,
		createPrefsStore,
		prefs,
		streamingBitratePref
	} from '#lib/prefs/index.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import CheckboxField from './CheckboxField.svelte';
	import { resolvePreferencesClient } from './client.js';
	import SelectField from './SelectField.svelte';
	import {
		type SegmentType,
		AUDIO_CHANNEL_OPTIONS,
		AUDIO_CODEC_OPTIONS,
		AUDIO_NORMALIZATION_OPTIONS,
		MAX_VIDEO_WIDTH_OPTIONS,
		SEGMENT_ACTIONS,
		SEGMENT_TYPES,
		SKIP_LENGTHS,
		STILL_WATCHING_VALUES,
		VIDEO_CODEC_OPTIONS,
		audioQualityOptions,
		mergeCustomPrefs,
		mergeUserConfiguration,
		videoQualityOptions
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
	let cultures = $state.raw<readonly CultureDto[]>([]);
	let castReceivers = $state.raw<readonly { Id: string; Name: string }[]>([]);
	let inNetwork = $state(true);
	let isSafari = $state(false);

	let draft = $state({
		allowedAudioChannels: '-1',
		audioLanguage: '',
		playDefaultAudioTrack: false,
		disableVbrAudio: false,
		videoInNetworkQuality: '',
		videoInternetQuality: '',
		musicQuality: '',
		chromecastQuality: '',
		maxVideoWidth: 0,
		limitSupportedVideoResolution: false,
		preferFmp4HlsContainer: true,
		cinemaMode: true,
		episodeAutoPlay: false,
		stillWatching: 'disabled' as StillWatchingOption,
		rememberAudioSelections: false,
		rememberSubtitleSelections: false,
		nextVideoInfoOverlay: true,
		castReceiverId: '',
		skipForwardLength: 30000,
		skipBackLength: 10000,
		segmentActions: {
			Intro: 'AskToSkip',
			Preview: 'None',
			Recap: 'None',
			Commercial: 'None',
			Outro: 'AskToSkip'
		} as Record<string, string>,
		enableDts: false,
		enableTrueHd: false,
		enableHi10p: false,
		preferredVideoCodec: '',
		preferredAudioCodec: '',
		audioNormalization: 'TrackGain',
		alwaysRemuxFlac: false,
		alwaysRemuxMp3: false
	});

	function defaultStorage(): Storage | null {
		try {
			return typeof localStorage === 'undefined' ? null : localStorage;
		} catch {
			return null;
		}
	}

	/** Certaines valeurs de la référence sont des libellés brut (H264, 360p). */
	function labelFor(key: string): string {
		return i18n.has(key) ? i18n.t(key) : key;
	}

	const languageOptions = $derived([
		{ value: '', label: i18n.t('AnyLanguage') },
		{ value: 'OriginalLanguage', label: i18n.t('OriginalLanguage') },
		...cultures.map((culture) => ({
			value: culture.ThreeLetterISOLanguageName ?? '',
			label: culture.DisplayName ?? culture.ThreeLetterISOLanguageName ?? ''
		}))
	]);
	const qualityOptions = $derived(
		videoQualityOptions(true).map((option) => ({
			value: option.bitrate > 0 ? String(option.bitrate) : '',
			label: option.bitrate > 0 ? option.name : i18n.t('Auto')
		}))
	);
	const musicOptions = $derived(
		audioQualityOptions().map((option) => ({
			value: option.bitrate > 0 ? String(option.bitrate) : '',
			label: option.bitrate > 0 ? option.name : i18n.t('Auto')
		}))
	);
	const maxWidthOptions = $derived(
		MAX_VIDEO_WIDTH_OPTIONS.map((option) => ({
			value: String(option.bitrate),
			label: labelFor(option.name)
		}))
	);
	const skipOptions = $derived(
		SKIP_LENGTHS.map((seconds) => ({
			value: String(seconds * 1000),
			label: i18n.t('ValueSeconds', [seconds])
		}))
	);
	const audioChannelOptions = $derived(
		AUDIO_CHANNEL_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const normalizationOptions = $derived(
		AUDIO_NORMALIZATION_OPTIONS.map((option) => ({
			value: option.value,
			label: i18n.t(option.labelKey)
		}))
	);
	const videoCodecOptions = $derived(
		VIDEO_CODEC_OPTIONS.map((option) => ({ value: option.value, label: labelFor(option.labelKey) }))
	);
	const audioCodecOptions = $derived(
		AUDIO_CODEC_OPTIONS.map((option) => ({ value: option.value, label: labelFor(option.labelKey) }))
	);
	const segmentActionOptions = $derived(
		SEGMENT_ACTIONS.map((option) => ({ value: option.value, label: i18n.t(option.labelKey) }))
	);
	const stillWatchingOptions = $derived(
		STILL_WATCHING_VALUES.map((value) => ({
			value,
			label:
				value === 'disabled'
					? i18n.t('Disabled')
					: i18n.t('StillWatchingOption', [
							STILL_WATCHING_CONFIGURATION[value].count,
							Math.round(STILL_WATCHING_CONFIGURATION[value].duration / 60000)
						])
		}))
	);

	const transcodeVideo = $derived(user?.Policy?.EnableVideoPlaybackTranscoding === true);
	const transcodeAudio = $derived(user?.Policy?.EnableAudioPlaybackTranscoding === true);
	const showCast = $derived(transcodeVideo && castReceivers.length > 0);

	function qualityValue(pref: 'Video' | 'Audio', network: boolean): string {
		const automatic = store.get(automaticBitratePref(pref, network));
		return automatic ? '' : String(store.get(streamingBitratePref(pref, network)));
	}

	function applyQuality(pref: 'Video' | 'Audio', network: boolean, value: string): void {
		if (value) {
			store.set(streamingBitratePref(pref, network), Number(value));
			store.set(automaticBitratePref(pref, network), false);
		} else {
			store.set(automaticBitratePref(pref, network), true);
		}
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

			const [loadedUser, loadedDisplay, loadedCultures, system, endpoint] = await Promise.all([
				client.getUser(userId),
				client.getDisplayPreferences(userId),
				client.getCultures(),
				client.getSystemInfo(),
				client.getEndpointInfo().catch(() => null)
			]);

			user = loadedUser;
			displayPrefs = loadedDisplay;
			cultures = loadedCultures;
			castReceivers = (system.CastReceiverApplications ?? []).map((receiver) => ({
				Id: receiver.Id,
				Name: receiver.Name
			}));
			inNetwork = endpoint?.IsInNetwork !== false;

			store.hydrateCustomPrefs(loadedDisplay.CustomPrefs ?? {});
			store.hydrateUserConfiguration(loadedUser.Configuration ?? {});

			const configuration = loadedUser.Configuration ?? {};
			draft = {
				allowedAudioChannels: store.get(prefs.allowedAudioChannels) ?? '-1',
				audioLanguage: configuration.AudioLanguagePreference ?? '',
				playDefaultAudioTrack: configuration.PlayDefaultAudioTrack === true,
				disableVbrAudio: store.get(prefs.disableVbrAudio),
				videoInNetworkQuality: qualityValue('Video', true),
				videoInternetQuality: qualityValue('Video', false),
				musicQuality: qualityValue('Audio', false),
				chromecastQuality: String(store.get(prefs.chromecastBitrate) ?? ''),
				maxVideoWidth: store.get(prefs.maxVideoWidth),
				limitSupportedVideoResolution: store.get(prefs.limitSupportedVideoResolution),
				preferFmp4HlsContainer: store.get(prefs.preferFmp4HlsContainer),
				cinemaMode: store.get(prefs.cinemaMode),
				episodeAutoPlay: configuration.EnableNextEpisodeAutoPlay === true,
				stillWatching: store.get(prefs.stillWatchingPrompt) as StillWatchingOption,
				rememberAudioSelections: configuration.RememberAudioSelections === true,
				rememberSubtitleSelections: configuration.RememberSubtitleSelections === true,
				nextVideoInfoOverlay: store.get(prefs.nextVideoInfoOverlay),
				castReceiverId: configuration.CastReceiverId ?? '',
				skipForwardLength: store.get(prefs.skipForwardLength),
				skipBackLength: store.get(prefs.skipBackLength),
				segmentActions: {
					Intro: store.get(prefs.segmentAction('Intro')),
					Preview: store.get(prefs.segmentAction('Preview')),
					Recap: store.get(prefs.segmentAction('Recap')),
					Commercial: store.get(prefs.segmentAction('Commercial')),
					Outro: store.get(prefs.segmentAction('Outro'))
				},
				enableDts: store.get(prefs.enableDts),
				enableTrueHd: store.get(prefs.enableTrueHd),
				enableHi10p: store.get(prefs.enableHi10p),
				preferredVideoCodec: store.get(prefs.preferredTranscodeVideoCodec) ?? '',
				preferredAudioCodec: store.get(prefs.preferredTranscodeVideoAudioCodec) ?? '',
				audioNormalization: store.get(prefs.audioNormalization) ?? 'TrackGain',
				alwaysRemuxFlac: store.get(prefs.alwaysRemuxFlac),
				alwaysRemuxMp3: store.get(prefs.alwaysRemuxMp3)
			};

			isSafari =
				typeof navigator !== 'undefined' &&
				/^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
			status = 'ready';
		} catch (error) {
			console.error('playback prefs load', error);
			status = 'error';
		}
	}

	async function save(): Promise<void> {
		if (!client || !userId || !user || saving) return;

		saving = true;
		saved = false;
		saveError = false;

		const configuration = mergeUserConfiguration(user.Configuration, {
			AudioLanguagePreference: draft.audioLanguage,
			PlayDefaultAudioTrack: draft.playDefaultAudioTrack,
			EnableNextEpisodeAutoPlay: draft.episodeAutoPlay,
			RememberAudioSelections: draft.rememberAudioSelections,
			RememberSubtitleSelections: draft.rememberSubtitleSelections,
			CastReceiverId: draft.castReceiverId || null
		});

		const customChanges: Record<string, string> = {};
		if (draft.skipForwardLength !== store.get(prefs.skipForwardLength)) {
			customChanges.skipForwardLength = String(draft.skipForwardLength);
		}
		if (draft.skipBackLength !== store.get(prefs.skipBackLength)) {
			customChanges.skipBackLength = String(draft.skipBackLength);
		}
		if (draft.nextVideoInfoOverlay !== store.get(prefs.nextVideoInfoOverlay)) {
			customChanges.enableNextVideoInfoOverlay = String(draft.nextVideoInfoOverlay);
		}
		const custom = mergeCustomPrefs(displayPrefs?.CustomPrefs, customChanges);

		try {
			const requests: Promise<unknown>[] = [
				client.updateUserConfiguration(userId, configuration)
			];
			if (custom.changed && displayPrefs) {
				requests.push(
					client.updateDisplayPreferences(userId, { ...displayPrefs, CustomPrefs: custom.next })
				);
			}

			store.set(prefs.allowedAudioChannels, draft.allowedAudioChannels);
			store.set(prefs.disableVbrAudio, draft.disableVbrAudio);
			applyQuality('Video', true, draft.videoInNetworkQuality);
			applyQuality('Video', false, draft.videoInternetQuality);
			applyQuality('Audio', false, draft.musicQuality);
			store.set(prefs.chromecastBitrate, draft.chromecastQuality ? Number(draft.chromecastQuality) : null);
			store.set(prefs.maxVideoWidth, draft.maxVideoWidth);
			store.set(prefs.limitSupportedVideoResolution, draft.limitSupportedVideoResolution);
			store.set(prefs.preferFmp4HlsContainer, draft.preferFmp4HlsContainer);
			store.set(prefs.cinemaMode, draft.cinemaMode);
			store.set(prefs.stillWatchingPrompt, draft.stillWatching);
			store.set(prefs.nextVideoInfoOverlay, draft.nextVideoInfoOverlay);
			store.set(prefs.skipForwardLength, draft.skipForwardLength);
			store.set(prefs.skipBackLength, draft.skipBackLength);
			for (const [type, value] of Object.entries(draft.segmentActions)) {
				store.set(prefs.segmentAction(type as SegmentType), value);
			}
			store.set(prefs.enableDts, draft.enableDts);
			store.set(prefs.enableTrueHd, draft.enableTrueHd);
			store.set(prefs.enableHi10p, draft.enableHi10p);
			store.set(prefs.preferredTranscodeVideoCodec, draft.preferredVideoCodec);
			store.set(prefs.preferredTranscodeVideoAudioCodec, draft.preferredAudioCodec);
			store.set(prefs.audioNormalization, draft.audioNormalization);
			store.set(prefs.alwaysRemuxFlac, draft.alwaysRemuxFlac);
			store.set(prefs.alwaysRemuxMp3, draft.alwaysRemuxMp3);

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

<div class="preferences-page" data-testid="playback-preferences-page">
	<h1 class="pref-title">{i18n.t('TitlePlayback')}</h1>

	{#if status === 'loading'}
		<Loading variant="detail" rows={6} />
	{:else if status === 'error'}
		<ErrorState
			headingLevel={2}
			title={i18n.t('TitlePlayback')}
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
				<h2 class="pref-section-title">{i18n.t('HeaderAudioSettings')}</h2>
				<SelectField
					id="pref-audio-channels"
					label={i18n.t('LabelAllowedAudioChannels')}
					value={draft.allowedAudioChannels}
					options={audioChannelOptions}
					onChange={(value) => (draft.allowedAudioChannels = value)}
				/>
				<SelectField
					id="pref-audio-language"
					label={i18n.t('LabelAudioLanguagePreference')}
					value={draft.audioLanguage}
					options={languageOptions}
					onChange={(value) => (draft.audioLanguage = value)}
				/>
				<CheckboxField
					id="pref-play-default-audio"
					label={i18n.t('LabelPlayDefaultAudioTrack')}
					checked={draft.playDefaultAudioTrack}
					onChange={(checked) => (draft.playDefaultAudioTrack = checked)}
				/>
				<CheckboxField
					id="pref-disable-vbr"
					label={i18n.t('LabelDisableVbrAudioEncoding')}
					checked={draft.disableVbrAudio}
					help={i18n.t('DisableVbrAudioEncodingHelp')}
					onChange={(checked) => (draft.disableVbrAudio = checked)}
				/>
			</section>

			{#if transcodeVideo}
				<section class="pref-section">
					<h2 class="pref-section-title">{i18n.t('HeaderVideoQuality')}</h2>
					{#if inNetwork}
						<SelectField
							id="pref-quality-in-network"
							label={i18n.t('LabelHomeNetworkQuality')}
							value={draft.videoInNetworkQuality}
							options={qualityOptions}
							onChange={(value) => (draft.videoInNetworkQuality = value)}
						/>
					{:else}
						<SelectField
							id="pref-quality-internet"
							label={i18n.t('LabelInternetQuality')}
							value={draft.videoInternetQuality}
							options={qualityOptions}
							onChange={(value) => (draft.videoInternetQuality = value)}
						/>
					{/if}
					{#if showCast}
						<SelectField
							id="pref-chromecast-quality"
							label={i18n.t('LabelMaxChromecastBitrate')}
							value={draft.chromecastQuality}
							options={qualityOptions}
							onChange={(value) => (draft.chromecastQuality = value)}
						/>
					{/if}
					<SelectField
						id="pref-max-video-width"
						label={i18n.t('LabelMaxVideoResolution')}
						value={String(draft.maxVideoWidth)}
						options={maxWidthOptions}
						onChange={(value) => (draft.maxVideoWidth = Number(value))}
					/>
					<CheckboxField
						id="pref-limit-resolution"
						label={i18n.t('LimitSupportedVideoResolution')}
						checked={draft.limitSupportedVideoResolution}
						help={i18n.t('LimitSupportedVideoResolutionHelp')}
						onChange={(checked) => (draft.limitSupportedVideoResolution = checked)}
					/>
				</section>
			{/if}

			{#if transcodeAudio && !inNetwork}
				<section class="pref-section">
					<h2 class="pref-section-title">{i18n.t('HeaderMusicQuality')}</h2>
					<SelectField
						id="pref-music-quality"
						label={i18n.t('LabelInternetQuality')}
						value={draft.musicQuality}
						options={musicOptions}
						onChange={(value) => (draft.musicQuality = value)}
					/>
				</section>
			{/if}

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('TabAdvanced')}</h2>
				<CheckboxField
					id="pref-prefer-fmp4"
					label={i18n.t('PreferFmp4HlsContainer')}
					checked={draft.preferFmp4HlsContainer}
					help={i18n.t('PreferFmp4HlsContainerHelp')}
					onChange={(checked) => (draft.preferFmp4HlsContainer = checked)}
				/>
				<CheckboxField
					id="pref-cinema-mode"
					label={i18n.t('EnableCinemaMode')}
					checked={draft.cinemaMode}
					help={i18n.t('CinemaModeConfigurationHelp')}
					onChange={(checked) => (draft.cinemaMode = checked)}
				/>
				<CheckboxField
					id="pref-episode-autoplay"
					label={i18n.t('PlayNextEpisodeAutomatically')}
					checked={draft.episodeAutoPlay}
					onChange={(checked) => (draft.episodeAutoPlay = checked)}
				/>
				<SelectField
					id="pref-still-watching"
					label={i18n.t('StillWatchingPrompt')}
					value={draft.stillWatching}
					options={stillWatchingOptions}
					onChange={(value) => (draft.stillWatching = value as StillWatchingOption)}
				/>
				<CheckboxField
					id="pref-remember-audio"
					label={i18n.t('RememberAudioSelections')}
					checked={draft.rememberAudioSelections}
					help={i18n.t('RememberAudioSelectionsHelp')}
					onChange={(checked) => (draft.rememberAudioSelections = checked)}
				/>
				<CheckboxField
					id="pref-remember-subtitle"
					label={i18n.t('RememberSubtitleSelections')}
					checked={draft.rememberSubtitleSelections}
					help={i18n.t('RememberSubtitleSelectionsHelp')}
					onChange={(checked) => (draft.rememberSubtitleSelections = checked)}
				/>
				<CheckboxField
					id="pref-next-video-overlay"
					label={i18n.t('EnableNextVideoInfoOverlay')}
					checked={draft.nextVideoInfoOverlay}
					help={i18n.t('EnableNextVideoInfoOverlayHelp')}
					onChange={(checked) => (draft.nextVideoInfoOverlay = checked)}
				/>
				{#if castReceivers.length > 0}
					<SelectField
						id="pref-cast-receiver"
						label={i18n.t('LabelChromecastVersion')}
						value={draft.castReceiverId}
						options={castReceivers.map((receiver) => ({
							value: receiver.Id,
							label: receiver.Name
						}))}
						onChange={(value) => (draft.castReceiverId = value)}
					/>
				{/if}
				<SelectField
					id="pref-skip-forward"
					label={i18n.t('LabelSkipForwardLength')}
					value={String(draft.skipForwardLength)}
					options={skipOptions}
					onChange={(value) => (draft.skipForwardLength = Number(value))}
				/>
				<SelectField
					id="pref-skip-back"
					label={i18n.t('LabelSkipBackLength')}
					value={String(draft.skipBackLength)}
					options={skipOptions}
					onChange={(value) => (draft.skipBackLength = Number(value))}
				/>
				<h3 class="pref-section-title">{i18n.t('HeaderMediaSegmentActions')}</h3>
				{#each SEGMENT_TYPES as segment (segment.value)}
					<SelectField
						id={`pref-segment-${segment.value}`}
						label={i18n.t('LabelMediaSegmentsType', [i18n.t(segment.labelKey)])}
						value={draft.segmentActions[segment.value] ?? 'None'}
						options={segmentActionOptions}
						onChange={(value) => (draft.segmentActions[segment.value] = value)}
					/>
				{/each}
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderVideoAdvanced')}</h2>
				<CheckboxField
					id="pref-enable-dts"
					label={i18n.t('EnableDts')}
					checked={draft.enableDts}
					help={i18n.t('EnableDtsHelp')}
					onChange={(checked) => (draft.enableDts = checked)}
				/>
				<CheckboxField
					id="pref-enable-truehd"
					label={i18n.t('EnableTrueHd')}
					checked={draft.enableTrueHd}
					help={i18n.t('EnableTrueHdHelp')}
					onChange={(checked) => (draft.enableTrueHd = checked)}
				/>
				{#if isSafari}
					<CheckboxField
						id="pref-enable-hi10p"
						label={i18n.t('EnableHi10p')}
						checked={draft.enableHi10p}
						help={i18n.t('EnableHi10pHelp')}
						onChange={(checked) => (draft.enableHi10p = checked)}
					/>
				{/if}
				<SelectField
					id="pref-video-codec"
					label={i18n.t('LabelSelectPreferredTranscodeVideoCodec')}
					value={draft.preferredVideoCodec}
					options={videoCodecOptions}
					help={i18n.t('SelectPreferredTranscodeVideoCodecHelp')}
					onChange={(value) => (draft.preferredVideoCodec = value)}
				/>
				<SelectField
					id="pref-audio-codec"
					label={i18n.t('LabelSelectPreferredTranscodeVideoAudioCodec')}
					value={draft.preferredAudioCodec}
					options={audioCodecOptions}
					help={i18n.t('SelectPreferredTranscodeVideoAudioCodecHelp')}
					onChange={(value) => (draft.preferredAudioCodec = value)}
				/>
			</section>

			<section class="pref-section">
				<h2 class="pref-section-title">{i18n.t('HeaderAudioAdvanced')}</h2>
				<SelectField
					id="pref-normalization"
					label={i18n.t('LabelSelectAudioNormalization')}
					value={draft.audioNormalization}
					options={normalizationOptions}
					help={i18n.t('SelectAudioNormalizationHelp')}
					onChange={(value) => (draft.audioNormalization = value)}
				/>
				<CheckboxField
					id="pref-remux-flac"
					label={i18n.t('LabelAlwaysRemuxFlacAudioFiles')}
					checked={draft.alwaysRemuxFlac}
					help={i18n.t('AlwaysRemuxFlacAudioFilesHelp')}
					onChange={(checked) => (draft.alwaysRemuxFlac = checked)}
				/>
				<CheckboxField
					id="pref-remux-mp3"
					label={i18n.t('LabelAlwaysRemuxMp3AudioFiles')}
					checked={draft.alwaysRemuxMp3}
					help={i18n.t('AlwaysRemuxMp3AudioFilesHelp')}
					onChange={(checked) => (draft.alwaysRemuxMp3 = checked)}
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
