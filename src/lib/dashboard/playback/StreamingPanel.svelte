<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import type { JellyfinApiClient, ServerConfiguration } from '#lib/api/index.js';
	import { resolveActiveClient } from '#lib/dashboard/libraries/active-client.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import PlaybackForm from './PlaybackForm.svelte';
	import SettingsField from './SettingsField.svelte';
	import { numberIssueFor, type Translate } from './messages.js';
	import {
		applyStreamingSettings,
		readStreamingSettings,
		STREAMING_FIELD,
		validateStreamingSettings,
		type StreamingSettings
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
	let values = $state<StreamingSettings>(readStreamingSettings({}));

	const issues = $derived(validateStreamingSettings(values));

	function errorFor(): string | undefined {
		if (!showErrors) return undefined;

		return numberIssueFor(issues[0], STREAMING_FIELD.rule, translate);
	}

	function update(value: string): void {
		values = { bitrateLimitMbps: value };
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
			values = readStreamingSettings(loaded);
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
			const applied = applyStreamingSettings(configuration, values);
			await resolvedClient.updateConfiguration(applied);
			configuration = applied;
			values = readStreamingSettings(applied);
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
	errorKey="StreamingLoadError"
	testId="streaming-form"
	onsubmit={(event) => void save(event)}
	onretry={() => load()}
>
	<div class="pb-group">
		<SettingsField
			id="streaming-bitrateLimitMbps"
			label={i18n.t(STREAMING_FIELD.labelKey)}
			help={STREAMING_FIELD.helpKey ? i18n.t(STREAMING_FIELD.helpKey) : undefined}
			value={values.bitrateLimitMbps}
			type="number"
			inputmode="decimal"
			min={STREAMING_FIELD.rule.min}
			max={STREAMING_FIELD.rule.max}
			step={STREAMING_FIELD.step}
			disabled={saving}
			error={errorFor()}
			onvalue={update}
		/>
	</div>
</PlaybackForm>
