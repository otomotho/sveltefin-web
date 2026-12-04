<script lang="ts">
	import type { Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import './forms.css';

	let {
		status,
		saved = false,
		saving = false,
		saveError = false,
		validationSummary = false,
		errorKey,
		testId,
		onsubmit,
		onretry,
		children
	}: {
		status: 'loading' | 'ready' | 'error';
		saved?: boolean;
		saving?: boolean;
		saveError?: boolean;
		validationSummary?: boolean;
		errorKey: string;
		testId: string;
		onsubmit: (event: SubmitEvent) => void;
		onretry: () => void;
		children: Snippet;
	} = $props();

	const i18n = getI18nStore();
</script>

{#if status === 'loading'}
	<Loading />
{:else if status === 'error'}
	<ErrorState message={i18n.t(errorKey)} onRetry={onretry} />
{:else}
	<form class="pb-form" data-testid={testId} novalidate {onsubmit}>
		{#if saved}
			<p class="pb-notice" role="status">{i18n.t('SettingsSaved')}</p>
		{/if}
		{#if saveError}
			<p class="pb-notice pb-error" role="alert">{i18n.t('App.LibrariesSaveError')}</p>
		{/if}
		{#if validationSummary}
			<p class="pb-notice pb-error" role="alert">{i18n.t('App.PlaybackValidationSummary')}</p>
		{/if}

		{@render children()}

		<div class="pb-actions">
			<button class="pb-button pb-primary" type="submit" disabled={saving}>
				{i18n.t('Save')}
			</button>
		</div>
	</form>
{/if}
