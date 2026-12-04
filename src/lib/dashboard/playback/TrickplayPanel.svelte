<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type {
		JellyfinApiClient,
		ProcessPriorityClass,
		ServerConfiguration,
		TaskInfo,
		TrickplayScanBehavior
	} from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { completionStatusKey, taskStateKey } from '#lib/tasks/model.js';

	import PlaybackForm from './PlaybackForm.svelte';
	import SettingsCheck from './SettingsCheck.svelte';
	import SettingsField from './SettingsField.svelte';
	import SettingsSelect from './SettingsSelect.svelte';
	import { numberIssueFor, type Translate } from './messages.js';
	import {
		applyTrickplaySettings,
		readTrickplaySettings,
		TRICKPLAY_FIELDS,
		TRICKPLAY_PRIORITIES,
		TRICKPLAY_SCAN_BEHAVIORS,
		validateTrickplaySettings,
		type TrickplayNumberField,
		type TrickplaySettings
	} from './settings.js';

	let {
		client = undefined
	}: {
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const translate: Translate = (key, params) => i18n.t(key, params);
	const resolvedClient = untrack(() => resolveActiveClient(client));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let saving = $state(false);
	let saved = $state(false);
	let saveError = $state(false);
	let showErrors = $state(false);
	let configuration = $state.raw<ServerConfiguration | null>(null);
	let values = $state<TrickplaySettings>(readTrickplaySettings({}));
	let task = $state.raw<TaskInfo | null>(null);
	let tasksLoaded = $state(false);

	const issues = $derived(validateTrickplaySettings(values));

	function errorFor(field: TrickplayNumberField): string | undefined {
		if (!showErrors) return undefined;
		const spec = TRICKPLAY_FIELDS.find((entry) => entry.field === field);
		const issue = issues.find((entry) => entry.field === field);

		return issue && issue.field !== 'widthResolutions'
			? numberIssueFor(issue, spec?.rule ?? { min: 0 }, translate)
			: undefined;
	}

	const widthsError = $derived.by(() => {
		if (!showErrors) return undefined;
		const issue = issues.find((entry) => entry.field === 'widthResolutions');
		if (!issue) return undefined;

		return issue.code === 'required'
			? i18n.t('App.PlaybackRequired')
			: i18n.t('App.PlaybackResolutionList');
	});

	function update<K extends keyof TrickplaySettings>(field: K, value: TrickplaySettings[K]): void {
		values = { ...values, [field]: value };
		saved = false;
	}

	function taskStateLabel(state: TaskInfo['State']): string {
		return i18n.t(taskStateKey(state));
	}

	function lastRunLabel(result: TaskInfo['LastExecutionResult']): string {
		const key = completionStatusKey(result?.Status);

		return key ? i18n.t(key) : '—';
	}

	function progressLabel(current: TaskInfo | null): string {
		if (current?.State !== 'Running' && current?.State !== 'Cancelling') return '—';
		const progress = current.CurrentProgressPercentage;

		return progress == null ? '—' : `${Math.round(progress)} %`;
	}

	async function loadTasks(): Promise<void> {
		if (!resolvedClient) {
			tasksLoaded = true;
			return;
		}

		try {
			const tasks = await resolvedClient.getScheduledTasks();
			task = tasks.find((entry) => /trickplay/i.test(entry.Name ?? '')) ?? null;
		} catch {
			task = null;
		} finally {
			tasksLoaded = true;
		}
	}

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const loaded = await resolvedClient.getConfiguration();
			configuration = loaded;
			values = readTrickplaySettings(loaded);
			showErrors = false;
			saved = false;
			saveError = false;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (!resolvedClient || !configuration) return;

		showErrors = true;
		if (issues.length > 0) return;

		saving = true;
		saved = false;
		saveError = false;

		try {
			const applied = applyTrickplaySettings(configuration, values);
			await resolvedClient.updateConfiguration(applied);
			configuration = applied;
			values = readTrickplaySettings(applied);
			showErrors = false;
			saved = true;
		} catch {
			saveError = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		void load();
		void loadTasks();
	});
</script>

<div class="pb-panel">
	<PlaybackForm
		{status}
		{saved}
		{saving}
		{saveError}
		validationSummary={showErrors && issues.length > 0}
		errorKey="TrickplayLoadError"
		testId="trickplay-form"
		onsubmit={(event) => void save(event)}
		onretry={() => load()}
	>
		<div class="pb-group">
			<SettingsCheck
				id="trickplay-enableHwAcceleration"
				label={i18n.t('LabelTrickplayAccel')}
				checked={values.enableHwAcceleration}
				disabled={saving}
				onchange={(checked) => update('enableHwAcceleration', checked)}
			/>

			<SettingsCheck
				id="trickplay-enableHwEncoding"
				label={i18n.t('LabelTrickplayAccelEncoding')}
				help={i18n.t('LabelTrickplayAccelEncodingHelp')}
				checked={values.enableHwEncoding}
				disabled={saving}
				onchange={(checked) => update('enableHwEncoding', checked)}
			/>

			<SettingsCheck
				id="trickplay-enableKeyFrameOnlyExtraction"
				label={i18n.t('LabelTrickplayKeyFrameOnlyExtraction')}
				help={i18n.t('LabelTrickplayKeyFrameOnlyExtractionHelp')}
				checked={values.enableKeyFrameOnlyExtraction}
				disabled={saving}
				onchange={(checked) => update('enableKeyFrameOnlyExtraction', checked)}
			/>

			<SettingsSelect
				id="trickplay-scanBehavior"
				label={i18n.t('LabelScanBehavior')}
				help={i18n.t('LabelScanBehaviorHelp')}
				value={values.scanBehavior}
				options={TRICKPLAY_SCAN_BEHAVIORS}
				disabled={saving}
				onvalue={(value) => update('scanBehavior', value as TrickplayScanBehavior)}
			/>

			<SettingsSelect
				id="trickplay-processPriority"
				label={i18n.t('LabelProcessPriority')}
				help={i18n.t('LabelProcessPriorityHelp')}
				value={values.processPriority}
				options={TRICKPLAY_PRIORITIES}
				disabled={saving}
				onvalue={(value) => update('processPriority', value as ProcessPriorityClass)}
			/>

			<SettingsField
				id="trickplay-interval"
				label={i18n.t('LabelImageInterval')}
				help={i18n.t('LabelImageIntervalHelp')}
				value={values.interval}
				type="number"
				inputmode="numeric"
				min={1}
				step={1}
				disabled={saving}
				error={errorFor('interval')}
				onvalue={(value) => update('interval', value)}
			/>

			<SettingsField
				id="trickplay-widthResolutions"
				label={i18n.t('LabelWidthResolutions')}
				help={i18n.t('LabelWidthResolutionsHelp')}
				value={values.widthResolutions}
				disabled={saving}
				error={widthsError}
				onvalue={(value) => update('widthResolutions', value)}
			/>

			{#each TRICKPLAY_FIELDS.filter((field) => field.field !== 'interval') as spec (spec.field)}
				<SettingsField
					id={`trickplay-${spec.field}`}
					label={i18n.t(spec.labelKey)}
					help={spec.helpKey ? i18n.t(spec.helpKey) : undefined}
					value={values[spec.field]}
					type="number"
					inputmode="numeric"
					min={spec.rule.min}
					max={spec.rule.max}
					step={spec.step}
					disabled={saving}
					error={errorFor(spec.field)}
					onvalue={(value) => update(spec.field, value)}
				/>
			{/each}
		</div>
	</PlaybackForm>

	{#if status === 'ready'}
		<section class="pb-schedule" aria-labelledby="trickplay-schedule">
			<h2 id="trickplay-schedule">{i18n.t('App.PlaybackTrickplayScheduleTitle')}</h2>
			<p class="pb-help">{i18n.t('App.PlaybackTrickplayScheduleHelp')}</p>

			{#if tasksLoaded && task}
				<table class="pb-table">
					<tbody>
						<tr>
							<th scope="row">{i18n.t('App.PlaybackTrickplayState')}</th>
							<td>{taskStateLabel(task.State)}</td>
						</tr>
						<tr>
							<th scope="row">{i18n.t('App.PlaybackTrickplayProgress')}</th>
							<td>{progressLabel(task)}</td>
						</tr>
						<tr>
							<th scope="row">{i18n.t('App.PlaybackTrickplayLastRun')}</th>
							<td>{lastRunLabel(task.LastExecutionResult)}</td>
						</tr>
					</tbody>
				</table>
			{:else if tasksLoaded}
				<p class="pb-help">{i18n.t('App.PlaybackTrickplayTaskMissing')}</p>
			{/if}

			<a class="pb-link" href="#/dashboard/tasks">{i18n.t('App.PlaybackTrickplayViewTasks')}</a>
		</section>
	{/if}
</div>
