<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, LiveTvOptions } from '#lib/api/index.js';
	import DashboardShell from '#lib/dashboard/DashboardShell.svelte';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		applyDvrSettings,
		DVR_GUIDE_DAYS,
		readDvrSettings,
		type DvrSettings
	} from './model.js';

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const client = untrack(() => resolveActiveClient(clientProp));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let config = $state.raw<LiveTvOptions>({});
	let settings = $state<DvrSettings>(readDvrSettings({}));
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);

	onMount(() => {
		void load();
	});

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		saved = false;
		saveError = false;
		try {
			const loaded = await client.getNamedConfiguration<LiveTvOptions>('livetv');
			config = loaded ?? {};
			settings = readDvrSettings(config);
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	function update<K extends keyof DvrSettings>(field: K, value: DvrSettings[K]): void {
		settings = { ...settings, [field]: value };
		saved = false;
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!client || saving) return;

		saving = true;
		saveError = false;
		saved = false;
		try {
			const applied = applyDvrSettings(config, settings);
			await client.updateNamedConfiguration('livetv', applied);
			config = applied;
			settings = readDvrSettings(applied);
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	function cancel(): void {
		settings = readDvrSettings(config);
		saveError = false;
		saved = false;
	}
</script>

<DashboardShell {resolution}>
	<div class="recordings" data-testid="livetv-recordings-form">
		{#if status === 'loading'}
			<Loading variant="text" rows={6} label={i18n.t('App.Loading')} />
		{:else if status === 'error'}
			<ErrorState
				headingLevel={2}
				message={i18n.t('LiveTVPageLoadError')}
				onRetry={() => load()}
			/>
		{:else}
			<p class="help">{i18n.t('App.LiveTvAdminRecordingsHelp')}</p>

			<form class="form" onsubmit={(event) => void save(event)}>
				{#if saved}
					<p class="notice success" role="status">{i18n.t('SettingsSaved')}</p>
				{/if}
				{#if saveError}
					<p class="notice error" role="alert">{i18n.t('App.LiveTvAdminSaveFailed')}</p>
				{/if}

				<section class="group" aria-labelledby="dvr-general">
					<h2 id="dvr-general">{i18n.t('HeaderDVR')}</h2>

					<div class="field">
						<label for="dvr-guide-days">{i18n.t('LabelNumberOfGuideDays')}</label>
						<select
							id="dvr-guide-days"
							value={settings.guideDays}
							disabled={saving}
							aria-describedby="dvr-guide-days-help"
							onchange={(event) => update('guideDays', event.currentTarget.value)}
						>
							<option value="">{i18n.t('Auto')}</option>
							{#each DVR_GUIDE_DAYS as day (day)}
								<option value={String(day)}>{day}</option>
							{/each}
						</select>
						<p class="help" id="dvr-guide-days-help">{i18n.t('LabelNumberOfGuideDaysHelp')}</p>
					</div>

					<div class="field">
						<label for="dvr-recording-path">{i18n.t('LabelRecordingPath')}</label>
						<input
							id="dvr-recording-path"
							type="text"
							value={settings.recordingPath}
							autocomplete="off"
							aria-describedby="dvr-recording-path-help"
							disabled={saving}
							oninput={(event) => update('recordingPath', event.currentTarget.value)}
						/>
						<p class="help" id="dvr-recording-path-help">{i18n.t('LabelRecordingPathHelp')}</p>
					</div>

					<div class="field">
						<label for="dvr-movie-path">{i18n.t('LabelMovieRecordingPath')}</label>
						<input
							id="dvr-movie-path"
							type="text"
							value={settings.movieRecordingPath}
							autocomplete="off"
							disabled={saving}
							oninput={(event) => update('movieRecordingPath', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="dvr-series-path">{i18n.t('LabelSeriesRecordingPath')}</label>
						<input
							id="dvr-series-path"
							type="text"
							value={settings.seriesRecordingPath}
							autocomplete="off"
							disabled={saving}
							oninput={(event) => update('seriesRecordingPath', event.currentTarget.value)}
						/>
					</div>
				</section>

				<section class="group" aria-labelledby="dvr-padding">
					<h2 id="dvr-padding">{i18n.t('HeaderDefaultRecordingSettings')}</h2>

					<div class="field">
						<label for="dvr-pre-padding">{i18n.t('LabelStartWhenPossible')}</label>
						<div class="with-suffix">
							<input
								id="dvr-pre-padding"
								type="number"
								min="0"
								step="0.5"
								value={settings.prePaddingMinutes}
								disabled={saving}
								oninput={(event) => update('prePaddingMinutes', event.currentTarget.value)}
							/>
							<span>{i18n.t('MinutesBefore')}</span>
						</div>
					</div>

					<div class="field">
						<label for="dvr-post-padding">{i18n.t('LabelStopWhenPossible')}</label>
						<div class="with-suffix">
							<input
								id="dvr-post-padding"
								type="number"
								min="0"
								step="0.5"
								value={settings.postPaddingMinutes}
								disabled={saving}
								oninput={(event) => update('postPaddingMinutes', event.currentTarget.value)}
							/>
							<span>{i18n.t('MinutesAfter')}</span>
						</div>
					</div>
				</section>

				<section class="group" aria-labelledby="dvr-postprocessing">
					<h2 id="dvr-postprocessing">{i18n.t('HeaderRecordingPostProcessing')}</h2>

					<div class="field">
						<label for="dvr-post-processor">{i18n.t('LabelPostProcessor')}</label>
						<input
							id="dvr-post-processor"
							type="text"
							value={settings.postProcessor}
							autocomplete="off"
							disabled={saving}
							oninput={(event) => update('postProcessor', event.currentTarget.value)}
						/>
					</div>

					<div class="field">
						<label for="dvr-post-arguments">{i18n.t('LabelPostProcessorArguments')}</label>
						<input
							id="dvr-post-arguments"
							type="text"
							value={settings.postProcessorArguments}
							autocomplete="off"
							aria-describedby="dvr-post-arguments-help"
							disabled={saving}
							oninput={(event) =>
								update('postProcessorArguments', event.currentTarget.value)}
						/>
						<p class="help" id="dvr-post-arguments-help">
							{i18n.t('LabelPostProcessorArgumentsHelp')}
						</p>
					</div>
				</section>

				<section class="group" aria-labelledby="dvr-metadata">
					<h2 id="dvr-metadata">{i18n.t('HeaderRecordingMetadataSaving')}</h2>

					<div class="field check-field">
						<label class="check" for="dvr-save-nfo">
							<input
								id="dvr-save-nfo"
								type="checkbox"
								checked={settings.saveRecordingNFO}
								disabled={saving}
								onchange={(event) => update('saveRecordingNFO', event.currentTarget.checked)}
							/>
							<span>{i18n.t('SaveRecordingNFO')}</span>
						</label>
						<p class="help">{i18n.t('SaveRecordingNFOHelp')}</p>
					</div>

					<div class="field check-field">
						<label class="check" for="dvr-save-images">
							<input
								id="dvr-save-images"
								type="checkbox"
								checked={settings.saveRecordingImages}
								disabled={saving}
								onchange={(event) => update('saveRecordingImages', event.currentTarget.checked)}
							/>
							<span>{i18n.t('SaveRecordingImages')}</span>
						</label>
						<p class="help">{i18n.t('SaveRecordingImagesHelp')}</p>
					</div>
				</section>

				<div class="actions">
					<button class="button primary" type="submit" disabled={saving}>
						{i18n.t('Save')}
					</button>
					<button class="button" type="button" onclick={cancel} disabled={saving}>
						{i18n.t('ButtonCancel')}
					</button>
				</div>
			</form>
		{/if}
	</div>
</DashboardShell>

<style>
	.recordings {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 72ch;
	}

	.form {
		display: flex;
		flex-direction: column;
		gap: var(--space-32);
	}

	.group {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
	}

	label {
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	input:not([type='checkbox']),
	select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-16);
	}

	input[type='checkbox'] {
		flex: none;
		width: var(--space-20);
		height: var(--space-20);
		margin: var(--space-4) 0 0;
		accent-color: var(--color-accent);
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-height: var(--control-min);
		cursor: pointer;
	}

	.check span {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-regular);
	}

	.with-suffix {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.with-suffix input {
		flex: 1;
	}

	.with-suffix span {
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		white-space: nowrap;
	}

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.notice {
		margin: 0;
		padding: var(--space-12) var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.notice.success {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.notice.error {
		border-color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
	}

	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	input:focus-visible,
	select:focus-visible,
	.button:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	@media (min-width: 1920px) {
		.button,
		input:not([type='checkbox']),
		select {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
