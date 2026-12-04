<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, ServerConfiguration } from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import PlaybackForm from './PlaybackForm.svelte';
	import SettingsField from './SettingsField.svelte';
	import { numberIssueFor, type Translate } from './messages.js';
	import {
		applyResumeSettings,
		readResumeSettings,
		RESUME_FIELDS,
		validateResumeSettings,
		type ResumeField,
		type ResumeSettings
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
	let values = $state<ResumeSettings>(readResumeSettings({}));

	const issues = $derived(validateResumeSettings(values));

	function errorFor(field: ResumeField): string | undefined {
		if (!showErrors) return undefined;
		const spec = RESUME_FIELDS.find((entry) => entry.field === field);

		return numberIssueFor(
			issues.find((issue) => issue.field === field),
			spec?.rule ?? { min: 0 },
			translate
		);
	}

	function update(field: ResumeField, value: string): void {
		values = { ...values, [field]: value };
		saved = false;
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
			values = readResumeSettings(loaded);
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
			const applied = applyResumeSettings(configuration, values);
			await resolvedClient.updateConfiguration(applied);
			configuration = applied;
			values = readResumeSettings(applied);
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
	});
</script>

<PlaybackForm
	{status}
	{saved}
	{saving}
	{saveError}
	validationSummary={showErrors && issues.length > 0}
	errorKey="ResumeLoadError"
	testId="resume-form"
	onsubmit={(event) => void save(event)}
	onretry={() => load()}
>
	<div class="pb-group">
		{#each RESUME_FIELDS as spec (spec.field)}
			<SettingsField
				id={`resume-${spec.field}`}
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
