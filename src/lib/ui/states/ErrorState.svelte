<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { errorMessageKey } from './error-message.js';
	import { stateHeadingSize } from './heading-size.js';

	type HeadingLevel = 1 | 2 | 3;

	let {
		error,
		message,
		title,
		retryLabel,
		onRetry,
		headingLevel = 1
	}: {
		error?: unknown;
		message?: string;
		title?: string;
		retryLabel?: string;
		onRetry?: () => void | Promise<void>;
		headingLevel?: HeadingLevel;
	} = $props();

	const i18n = getI18nStore();
	const heading = $derived(`h${headingLevel}` as const);
	const headingSize = $derived(stateHeadingSize(headingLevel));
	const headingText = $derived(title ?? i18n.t('App.ErrorTitle'));
	const messageText = $derived(message ?? i18n.t(errorMessageKey(error)));
</script>

<section class="error" role="alert">
	<svelte:element
		this={heading}
		class="title"
		class:page-title={headingLevel === 1}
		data-size={headingSize}
	>
		{headingText}
	</svelte:element>
	<p class="message">{messageText}</p>

	{#if onRetry}
		<button class="retry" type="button" onclick={onRetry}>
			{retryLabel ?? i18n.t('App.Retry')}
		</button>
	{/if}
</section>

<style>
	.error {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		width: 100%;
		max-width: 62ch;
	}

	.title {
		margin: 0;
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	/* Titre imbriqué dans une section : suit la même échelle que `Empty`. */
	.title[data-size='16'] {
		font-size: var(--font-size-16);
	}

	.page-title {
		font-size: var(--font-size-32);
	}

	.message {
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-20);
	}

	.retry {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-24);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.retry:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	@media (min-width: 640px) {
		.page-title {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1920px) {
		.retry {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
