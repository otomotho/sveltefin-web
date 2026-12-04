<script lang="ts" module>
	let dialogCounter = 0;
</script>

<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient, LibraryScanMode, VirtualFolderInfo } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { resolveActiveClient } from './active-client.js';
	import {
		EMBEDDED_SUBTITLE_OPTIONS,
		REFRESH_INTERVAL_OPTIONS,
		readLibrarySettings,
		type LibraryOptionId,
		type LibrarySettings,
		type LibrarySettingsErrors,
		type MediaPathError
	} from './editor.js';
	import { createLibraryEditorStore } from './editor-store.svelte.js';

	type SettingsDraft = { -readonly [K in keyof LibrarySettings]: LibrarySettings[K] };

	let {
		library,
		client = undefined,
		onClose,
		onChanged = undefined
	}: {
		library: VirtualFolderInfo;
		client?: JellyfinApiClient | null;
		onClose: () => void;
		onChanged?: (() => void) | undefined;
	} = $props();

	const i18n = getI18nStore();
	const store = untrack(() =>
		createLibraryEditorStore({
			client: resolveActiveClient(client),
			library
		})
	);

	let panel = $state<HTMLDivElement | null>(null);
	let settings = $state<SettingsDraft>(
		untrack(() => readLibrarySettings(library.LibraryOptions ?? {}))
	);
	let baseline = $state<SettingsDraft>(
		untrack(() => readLibrarySettings(library.LibraryOptions ?? {}))
	);
	let settingsErrors = $state<LibrarySettingsErrors>({});
	let pathInput = $state('');
	let pathError = $state<MediaPathError | 'invalidItem' | 'api' | null>(null);
	let confirmingPath = $state<string | null>(null);
	let saveMessage = $state<'saved' | 'error' | null>(null);
	let scanMode = $state<LibraryScanMode>('default');
	let replaceAllImages = $state(false);

	dialogCounter += 1;
	const titleId = `library-editor-title-${dialogCounter}`;
	const fieldPrefix = `library-editor-${dialogCounter}`;
	const settingsFormId = `${fieldPrefix}-settings`;
	const dirty = $derived(!sameSettings(settings, baseline));

	onMount(() => {
		void store.load().then(() => {
			if (store.settings) {
				settings = { ...store.settings };
				baseline = { ...store.settings };
			}
		});

		void tick().then(() => {
			(getFocusableElements(panel)[0] ?? panel)?.focus();
		});
	});

	onDestroy(() => store.destroy());

	function sameSettings(left: SettingsDraft, right: SettingsDraft): boolean {
		return JSON.stringify(left) === JSON.stringify(right);
	}

	function set<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]): void {
		settings = { ...settings, [key]: value } as SettingsDraft;
	}

	function visible(id: LibraryOptionId): boolean {
		return (
			store.status === 'ready' &&
			libraryOptionVisible(id, store.library?.CollectionType, store.capabilities)
		);
	}

	// Import local pour garder la fonction pure dans le modèle et éviter un cycle.
	import { isLibraryOptionVisible as libraryOptionVisible } from './editor.js';

	function pathErrorText(error: MediaPathError | 'invalidItem' | 'api' | null): string | null {
		switch (error) {
			case 'empty':
				return i18n.t('App.LibraryEditorPathEmpty');
			case 'duplicate':
				return i18n.t('App.LibraryEditorPathDuplicate');
			case 'absolute':
				return i18n.t('App.LibraryEditorPathAbsolute');
			case 'invalidItem':
				return i18n.t('App.LibraryEditorInvalidItem');
			case 'api':
				return i18n.t('App.LibrariesActionError');
			default:
				return null;
		}
	}

	async function submitPath(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const result = await store.addPath(pathInput);
		if (result.ok) {
			pathInput = '';
			pathError = null;
			onChanged?.();
			return;
		}
		pathError = result.reason;
	}

	async function removePath(path: string): Promise<void> {
		if (confirmingPath !== path) {
			confirmingPath = path;
			return;
		}
		if (await store.removePath(path)) {
			confirmingPath = null;
			onChanged?.();
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		saveMessage = null;
		const result = await store.save(settings);
		if (result.ok) {
			settingsErrors = {};
			if (store.settings) {
				settings = { ...store.settings };
				baseline = { ...store.settings };
			} else {
				baseline = { ...settings };
			}
			saveMessage = 'saved';
			onChanged?.();
			return;
		}
		settingsErrors = result.fieldErrors;
		if (!result.fieldErrors.seasonZeroDisplayName && !result.fieldErrors.automaticRefreshIntervalDays) {
			saveMessage = 'error';
		}
	}

	async function startScan(): Promise<void> {
		await store.scan(scanMode, replaceAllImages);
	}

	async function cancelScan(): Promise<void> {
		await store.cancelScan();
	}

	function scanMessage(): string {
		if (store.scanState === 'cancelling') return i18n.t('App.LibraryScanCancelling');
		if (store.scanState === 'running') {
			return store.scanProgress !== null && store.scanProgress !== undefined
				? i18n.t('App.LibraryScanRunning', [String(Math.round(store.scanProgress))])
				: i18n.t('App.LibraryScanQueued');
		}
		if (store.lastScanOutcome === 'cancelled') return i18n.t('App.LibraryScanCancelled');
		if (store.lastScanOutcome === 'completed') return i18n.t('App.LibraryScanCompleted');
		return i18n.t('App.LibraryScanIdle');
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (!store.busy) onClose();
			return;
		}
		trapTabKey(panel, event);
	}

	function intervalKey(value: number): string {
		return value === 0 ? i18n.t('Never') : i18n.t('EveryNDays', [String(value)]);
	}

	function embeddedSubtitleKey(value: string): string {
		switch (value) {
			case 'AllowText':
				return i18n.t('AllowEmbeddedSubtitlesAllowTextOption');
			case 'AllowImage':
				return i18n.t('AllowEmbeddedSubtitlesAllowImageOption');
			case 'AllowNone':
				return i18n.t('AllowEmbeddedSubtitlesAllowNoneOption');
			default:
				return i18n.t('AllowEmbeddedSubtitlesAllowAllOption');
		}
	}
</script>

<div class="dialog-layer">
	<button
		class="scrim"
		type="button"
		tabindex="-1"
		aria-label={i18n.t('App.LibraryEditorBackdrop')}
		onclick={() => {
			if (!store.busy) onClose();
		}}
	></button>

	<div
		bind:this={panel}
		class="dialog"
		role="dialog"
		aria-modal="true"
		aria-labelledby={titleId}
		tabindex="-1"
		onkeydown={handleKeydown}
		data-testid="library-editor"
	>
		<header class="dialog-header">
			<h2 id={titleId}>
				{i18n.t('ManageLibrary')}
				<span class="library-name">{library.Name ?? ''}</span>
			</h2>
			<button
				class="icon-button"
				type="button"
				aria-label={i18n.t('ButtonClose')}
				onclick={onClose}
				disabled={store.busy}
			>
				✕
			</button>
		</header>

		{#if store.status === 'idle' || store.status === 'loading'}
			<Loading variant="detail" />
		{:else if store.status === 'error'}
			<p class="error" role="alert">{i18n.t('App.LibraryEditorLoadError')}</p>
		{:else}
			<div class="dialog-body">
				<section class="section" aria-labelledby="{fieldPrefix}-paths">
					<h3 id="{fieldPrefix}-paths">{i18n.t('Folders')}</h3>

					{#if store.paths.length === 0}
						<p class="hint">{i18n.t('PleaseAddAtLeastOneFolder')}</p>
					{:else}
						<ul class="paths">
							{#each store.paths as path (path)}
								<li>
									<code>{path}</code>
									{#if confirmingPath === path}
										<span class="confirm-actions">
											<button
												class="button danger"
												type="button"
												onclick={() => void removePath(path)}
												disabled={store.busy}
											>
												{i18n.t('App.LibraryEditorConfirmRemove')}
											</button>
											<button
												class="button"
												type="button"
												onclick={() => (confirmingPath = null)}
												disabled={store.busy}
											>
												{i18n.t('ButtonCancel')}
											</button>
										</span>
									{:else}
										<button
											class="button small"
											type="button"
											aria-label={i18n.t('App.LibraryEditorRemovePath', [path])}
											onclick={() => void removePath(path)}
											disabled={store.busy}
										>
											{i18n.t('Delete')}
										</button>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}

					<form class="path-form" onsubmit={(event) => void submitPath(event)}>
						<div class="field">
							<label for="{fieldPrefix}-path">{i18n.t('App.LibraryEditorPathLabel')}</label>
							<div class="path-row">
								<input
									id="{fieldPrefix}-path"
									name="path"
									type="text"
									value={pathInput}
									oninput={(event) => (pathInput = event.currentTarget.value)}
									aria-invalid={pathError ? 'true' : undefined}
									placeholder={i18n.t('App.LibraryEditorPathPlaceholder')}
									disabled={store.busy}
								/>
								<button class="button" type="submit" disabled={store.busy}>
									{i18n.t('Add')}
								</button>
							</div>
							{#if pathError}
								<p class="error" role="alert">{pathErrorText(pathError)}</p>
							{/if}
						</div>
					</form>
				</section>

				<form
					class="section settings"
					id={settingsFormId}
					onsubmit={(event) => void save(event)}
				>
					<h3>{i18n.t('HeaderLibrarySettings')}</h3>

					<label class="checkbox">
						<input
							type="checkbox"
							checked={settings.enabled}
							onchange={(event) => set('enabled', event.currentTarget.checked)}
							disabled={store.busy}
						/>
						<span>{i18n.t('EnableLibrary')}</span>
					</label>

					{#if visible('enablePhotos')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enablePhotos}
								onchange={(event) => set('enablePhotos', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('EnablePhotos')}</span>
						</label>
					{/if}

					{#if visible('enableRealtimeMonitor')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableRealtimeMonitor}
								onchange={(event) => set('enableRealtimeMonitor', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelEnableRealtimeMonitor')}</span>
						</label>
					{/if}

					{#if visible('enableLufsScan')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableLufsScan}
								onchange={(event) => set('enableLufsScan', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelEnableLUFSScan')}</span>
						</label>
					{/if}

					{#if visible('preferredMetadataLanguage')}
						<div class="field">
							<label for="{fieldPrefix}-language">{i18n.t('LabelMetadataDownloadLanguage')}</label>
							<select
								id="{fieldPrefix}-language"
								value={settings.preferredMetadataLanguage}
								onchange={(event) =>
									set('preferredMetadataLanguage', event.currentTarget.value)}
								disabled={store.busy}
							>
								<option value="">{i18n.t('None')}</option>
								{#each store.languages as language (language.TwoLetterISOLanguageName)}
									<option value={language.TwoLetterISOLanguageName}>
										{language.DisplayName ?? language.TwoLetterISOLanguageName}
									</option>
								{/each}
							</select>
						</div>

						<div class="field">
							<label for="{fieldPrefix}-country">{i18n.t('LabelCountry')}</label>
							<select
								id="{fieldPrefix}-country"
								value={settings.metadataCountryCode}
								onchange={(event) => set('metadataCountryCode', event.currentTarget.value)}
								disabled={store.busy}
							>
								<option value="">{i18n.t('None')}</option>
								{#each store.countries as country (country.TwoLetterISORegionName)}
									<option value={country.TwoLetterISORegionName}>
										{country.DisplayName ?? country.TwoLetterISORegionName}
									</option>
								{/each}
							</select>
						</div>

						<div class="field">
							<label for="{fieldPrefix}-refresh">
								{i18n.t('LabelAutomaticallyRefreshInternetMetadataEvery')}
							</label>
							<select
								id="{fieldPrefix}-refresh"
								value={String(settings.automaticRefreshIntervalDays)}
								aria-invalid={settingsErrors.automaticRefreshIntervalDays ? 'true' : undefined}
								onchange={(event) =>
									set('automaticRefreshIntervalDays', Number(event.currentTarget.value))}
								disabled={store.busy}
							>
								{#each REFRESH_INTERVAL_OPTIONS as value (value)}
									<option value={String(value)} selected={value === settings.automaticRefreshIntervalDays}>
										{intervalKey(value)}
									</option>
								{/each}
							</select>
							{#if settingsErrors.automaticRefreshIntervalDays}
								<p class="error">{i18n.t('App.LibrariesInvalidDuration')}</p>
							{/if}
						</div>
					{/if}

					{#if visible('seasonZeroDisplayName')}
						<div class="field">
							<label for="{fieldPrefix}-season-zero">
								{i18n.t('LabelSpecialSeasonsDisplayName')}
							</label>
							<input
								id="{fieldPrefix}-season-zero"
								type="text"
								value={settings.seasonZeroDisplayName}
								aria-invalid={settingsErrors.seasonZeroDisplayName ? 'true' : undefined}
								oninput={(event) =>
									set('seasonZeroDisplayName', event.currentTarget.value)}
								disabled={store.busy}
							/>
							{#if settingsErrors.seasonZeroDisplayName}
								<p class="error">{i18n.t('PleaseAddAtLeastOneFolder')}</p>
							{/if}
						</div>
					{/if}

					{#if visible('enableAutomaticSeriesGrouping')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableAutomaticSeriesGrouping}
								onchange={(event) =>
									set('enableAutomaticSeriesGrouping', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('OptionAutomaticallyGroupSeries')}</span>
						</label>
					{/if}

					{#if visible('enableEmbeddedTitles')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableEmbeddedTitles}
								onchange={(event) =>
									set('enableEmbeddedTitles', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('PreferEmbeddedTitlesOverFileNames')}</span>
						</label>
					{/if}

					{#if visible('enableEmbeddedExtrasTitles') && settings.enableEmbeddedTitles}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableEmbeddedExtrasTitles}
								onchange={(event) =>
									set('enableEmbeddedExtrasTitles', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('PreferEmbeddedExtrasTitlesOverFileNames')}</span>
						</label>
					{/if}

					{#if visible('enableEmbeddedEpisodeInfos')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableEmbeddedEpisodeInfos}
								onchange={(event) =>
									set('enableEmbeddedEpisodeInfos', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('PreferEmbeddedEpisodeInfosOverFileNames')}</span>
						</label>
					{/if}

					{#if visible('allowEmbeddedSubtitles')}
						<div class="field">
							<label for="{fieldPrefix}-embedded-subtitles">
								{i18n.t('AllowEmbeddedSubtitles')}
							</label>
							<select
								id="{fieldPrefix}-embedded-subtitles"
								value={settings.allowEmbeddedSubtitles}
								onchange={(event) =>
									set(
										'allowEmbeddedSubtitles',
										event.currentTarget.value as LibrarySettings['allowEmbeddedSubtitles']
									)}
								disabled={store.busy}
							>
								{#each EMBEDDED_SUBTITLE_OPTIONS as value (value)}
									<option {value}>{embeddedSubtitleKey(value)}</option>
								{/each}
							</select>
						</div>
					{/if}

					{#if visible('automaticallyAddToCollection')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.automaticallyAddToCollection}
								onchange={(event) =>
									set('automaticallyAddToCollection', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelAutomaticallyAddToCollection')}</span>
						</label>
					{/if}

					{#if visible('saveLocalMetadata')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.saveLocalMetadata}
								onchange={(event) =>
									set('saveLocalMetadata', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelSaveLocalMetadata')}</span>
						</label>
					{/if}

					{#if visible('enableTrickplayImageExtraction')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableTrickplayImageExtraction}
								onchange={(event) =>
									set('enableTrickplayImageExtraction', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('OptionExtractTrickplayImage')}</span>
						</label>
					{/if}

					{#if visible('extractTrickplayDuringScan')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.extractTrickplayDuringScan}
								onchange={(event) =>
									set('extractTrickplayDuringScan', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelExtractTrickplayDuringLibraryScan')}</span>
						</label>
					{/if}

					{#if visible('saveTrickplayWithMedia')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.saveTrickplayWithMedia}
								onchange={(event) =>
									set('saveTrickplayWithMedia', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelSaveTrickplayLocally')}</span>
						</label>
					{/if}

					{#if visible('enableChapterImageExtraction')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.enableChapterImageExtraction}
								onchange={(event) =>
									set('enableChapterImageExtraction', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('OptionExtractChapterImage')}</span>
						</label>
					{/if}

					{#if visible('extractChaptersDuringLibraryScan')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.extractChaptersDuringLibraryScan}
								onchange={(event) =>
									set('extractChaptersDuringLibraryScan', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelExtractChaptersDuringLibraryScan')}</span>
						</label>
					{/if}

					{#if visible('saveSubtitlesWithMedia')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.saveSubtitlesWithMedia}
								onchange={(event) =>
									set('saveSubtitlesWithMedia', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('SaveSubtitlesIntoMediaFolders')}</span>
						</label>
					{/if}

					{#if visible('requirePerfectSubtitleMatch')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.requirePerfectSubtitleMatch}
								onchange={(event) =>
									set('requirePerfectSubtitleMatch', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('OptionRequirePerfectSubtitleMatch')}</span>
						</label>
					{/if}

					{#if visible('skipSubtitlesIfEmbeddedSubtitlesPresent')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.skipSubtitlesIfEmbeddedSubtitlesPresent}
								onchange={(event) =>
									set(
										'skipSubtitlesIfEmbeddedSubtitlesPresent',
										event.currentTarget.checked
									)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelSkipIfGraphicalSubsPresent')}</span>
						</label>
					{/if}

					{#if visible('skipSubtitlesIfAudioTrackMatches')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.skipSubtitlesIfAudioTrackMatches}
								onchange={(event) =>
									set('skipSubtitlesIfAudioTrackMatches', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('LabelSkipIfAudioTrackPresent')}</span>
						</label>
					{/if}

					{#if visible('saveLyricsWithMedia')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.saveLyricsWithMedia}
								onchange={(event) =>
									set('saveLyricsWithMedia', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('SaveLyricsIntoMediaFolders')}</span>
						</label>
					{/if}

					{#if visible('preferNonstandardArtistsTag')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.preferNonstandardArtistsTag}
								onchange={(event) =>
									set('preferNonstandardArtistsTag', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('PreferNonstandardArtistsTag')}</span>
						</label>
					{/if}

					{#if visible('useCustomTagDelimiters')}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={settings.useCustomTagDelimiters}
								onchange={(event) =>
									set('useCustomTagDelimiters', event.currentTarget.checked)}
								disabled={store.busy}
							/>
							<span>{i18n.t('UseCustomTagDelimiters')}</span>
						</label>
					{/if}

					{#if visible('customTagDelimiters')}
						<div class="field">
							<label for="{fieldPrefix}-delimiters">{i18n.t('LabelCustomTagDelimiters')}</label>
							<input
								id="{fieldPrefix}-delimiters"
								type="text"
								value={settings.customTagDelimiters}
								oninput={(event) =>
									set('customTagDelimiters', event.currentTarget.value)}
								disabled={store.busy}
							/>
						</div>
					{/if}

					{#if visible('delimiterWhitelist')}
						<div class="field">
							<label for="{fieldPrefix}-whitelist">{i18n.t('LabelDelimiterWhitelist')}</label>
							<textarea
								id="{fieldPrefix}-whitelist"
								rows="3"
								value={settings.delimiterWhitelist}
								oninput={(event) =>
									set('delimiterWhitelist', event.currentTarget.value)}
								disabled={store.busy}
							></textarea>
						</div>
					{/if}

					{#if saveMessage}
						<p class={saveMessage === 'saved' ? 'success' : 'error'} role="status">
							{saveMessage === 'saved'
								? i18n.t('App.LibraryEditorSaved')
								: i18n.t('App.LibrariesSaveError')}
						</p>
					{/if}

				</form>

				<section class="section scan" aria-labelledby="{fieldPrefix}-scan">
					<h3 id="{fieldPrefix}-scan">{i18n.t('App.LibraryScanTitle')}</h3>

					<div class="field">
						<label for="{fieldPrefix}-scan-mode">{i18n.t('App.LibraryScanMode')}</label>
						<select
							id="{fieldPrefix}-scan-mode"
							value={scanMode}
							onchange={(event) =>
								(scanMode = event.currentTarget.value as LibraryScanMode)}
							disabled={store.scanState !== 'idle'}
						>
							<option value="default">{i18n.t('ScanForNewAndUpdatedFiles')}</option>
							<option value="missing">{i18n.t('SearchForMissingMetadata')}</option>
							<option value="all">{i18n.t('ReplaceAllMetadata')}</option>
						</select>
					</div>

					{#if scanMode === 'all'}
						<label class="checkbox">
							<input
								type="checkbox"
								checked={replaceAllImages}
								onchange={(event) => (replaceAllImages = event.currentTarget.checked)}
								disabled={store.scanState !== 'idle'}
							/>
							<span>{i18n.t('ReplaceExistingImages')}</span>
						</label>
					{/if}

					<div class="scan-status" role="status" aria-live="polite">
						<p>{scanMessage()}</p>
						{#if store.scanState !== 'idle' || store.scanProgress !== null}
							<progress
								max="100"
								value={store.scanProgress ?? undefined}
								aria-label={i18n.t('App.LibraryScanTitle')}
							>
								{store.scanProgress ?? 0}
							</progress>
						{/if}
					</div>

					<div class="actions">
						<button
							class="button primary"
							type="button"
							onclick={() => void startScan()}
							disabled={store.scanState !== 'idle'}
						>
							{i18n.t('App.LibraryScanStart')}
						</button>
						{#if store.scanState !== 'idle'}
							<button
								class="button danger"
								type="button"
								onclick={() => void cancelScan()}
								disabled={store.scanState === 'cancelling'}
							>
								{i18n.t('App.LibraryScanCancel')}
							</button>
						{/if}
					</div>
				</section>
			</div>
		{/if}

		<footer class="dialog-footer">
			<button class="button" type="button" onclick={onClose} disabled={store.busy}>
				{i18n.t('ButtonCancel')}
			</button>
			<button
				class="button primary"
				type="submit"
				form={settingsFormId}
				disabled={store.busy || store.status !== 'ready' || !dirty}
			>
				{i18n.t('Save')}
			</button>
		</footer>
	</div>
</div>

<style>
	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
	}

	.scrim {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
		cursor: pointer;
	}

	.dialog {
		position: relative;
		display: flex;
		flex-direction: column;
		width: min(720px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog-header {
		display: flex;
		gap: var(--space-16);
		align-items: flex-start;
		justify-content: space-between;
		padding: var(--space-24) var(--space-24) 0;
	}

	h2 {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.library-name {
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-regular);
		overflow-wrap: anywhere;
	}

	.icon-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: var(--control-min);
		height: var(--control-min);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
		cursor: pointer;
	}

	.dialog-body {
		display: flex;
		min-height: 0;
		flex-direction: column;
		gap: var(--space-24);
		overflow-y: auto;
		padding: var(--space-24);
	}

	.section {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		margin: 0;
		padding: 0;
		border: 0;
	}

	.section + .section {
		padding-top: var(--space-24);
		border-top: 1px solid var(--color-border);
	}

	h3 {
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
	}

	.paths {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.paths li {
		display: flex;
		gap: var(--space-8);
		align-items: center;
		justify-content: space-between;
		min-width: 0;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
	}

	code {
		min-width: 0;
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.confirm-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		flex: none;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	.path-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
	}

	.path-row input {
		flex: 1 1 240px;
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.checkbox {
		display: flex;
		gap: var(--space-8);
		align-items: flex-start;
		font-weight: var(--font-weight-regular);
	}

	.checkbox input {
		flex: none;
		width: 20px;
		height: 20px;
		margin-top: 2px;
	}

	input,
	select,
	textarea {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	textarea {
		padding: var(--space-8) var(--space-12);
	}

	input:focus-visible,
	select:focus-visible,
	textarea:focus-visible,
	.button:focus-visible,
	.icon-button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.button.small {
		min-height: 32px;
		padding: 0 var(--space-12);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.danger {
		border-color: var(--color-danger, var(--color-border));
		color: var(--color-danger-text, var(--color-text));
	}

	.error {
		margin: 0;
		color: var(--color-danger-text, var(--color-accent-text));
		font-size: var(--font-size-14);
	}

	.success {
		margin: 0;
		color: var(--color-success-text, var(--color-text));
		font-size: var(--font-size-14);
	}

	.hint {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.scan-status {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.scan-status p {
		margin: 0;
		font-size: var(--font-size-14);
	}

	progress {
		width: 100%;
		height: 8px;
	}

	.actions,
	.dialog-footer {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		align-items: center;
	}

	.actions {
		padding-top: var(--space-8);
	}

	.dialog-footer {
		justify-content: flex-end;
		padding: var(--space-16) var(--space-24) var(--space-24);
		border-top: 1px solid var(--color-border);
	}

	@media (max-width: 480px) {
		.dialog-layer {
			padding: 0;
		}

		.dialog {
			width: 100%;
			max-height: 100vh;
			min-height: 100vh;
			border: 0;
			border-radius: 0;
		}
	}
</style>
