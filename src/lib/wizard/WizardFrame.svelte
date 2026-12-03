<script lang="ts">
	import type { Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import Loading from '#lib/ui/states/Loading.svelte';

	import './wizard.css';

	import { WIZARD_STEPS, stepIndex, type WizardStepId } from './steps.js';

	let {
		step,
		title,
		description = undefined,
		busy = false,
		children
	}: {
		step: WizardStepId;
		title: string;
		description?: string;
		busy?: boolean;
		children: Snippet;
	} = $props();

	const i18n = getI18nStore();
	const index = $derived(stepIndex(step));
</script>

<div
	class="wizard-page"
	data-testid="wizard-step"
	data-step={step}
	data-status={busy ? 'loading' : 'ready'}
>
	<section
		class="wizard-card"
		aria-labelledby="wizard-title"
		aria-busy={busy ? 'true' : undefined}
	>
		<nav class="steps" aria-label={i18n.t('App.WizardStepList')}>
			<ol>
				{#each WIZARD_STEPS as entry, position (entry.id)}
					<li
						class:done={position < index}
						class:active={entry.id === step}
						aria-current={entry.id === step ? 'step' : undefined}
					>
						<span class="number" aria-hidden="true">{position + 1}</span>
						<span class="label">{i18n.t(entry.labelKey)}</span>
						<span class="visually-hidden">
							{position === index ? i18n.t('App.WizardCurrentStep') : ''}
						</span>
					</li>
				{/each}
			</ol>
			<p class="progress">
				{i18n.t('App.WizardProgress', [index + 1, WIZARD_STEPS.length])}
			</p>
		</nav>

		<h1 id="wizard-title" tabindex="-1">{title}</h1>
		{#if description}
			<p class="lede">{description}</p>
		{/if}

		{#if busy}
			<div class="busy" role="status">
				<Loading label={i18n.t('App.WizardLoading')} rows={2} />
			</div>
		{:else}
			{@render children()}
		{/if}

	</section>
</div>

<style>
	.wizard-page {
		display: flex;
		align-items: flex-start;
		justify-content: center;
		width: 100%;
		min-height: 100vh;
		padding: var(--space-24) var(--space-16);
		box-sizing: border-box;
	}

	.wizard-card {
		width: 100%;
		max-width: 56rem;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.steps {
		margin-bottom: var(--space-24);
	}

	.steps ol {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8) var(--space-12);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.steps li.done {
		color: var(--color-text);
	}

	.steps li.active {
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	.number {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: var(--space-24);
		height: var(--space-24);
		border: 1px solid currentColor;
		border-radius: 50%;
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.progress {
		margin: var(--space-8) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	h1 {
		margin: 0 0 var(--space-16);
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	h1:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: var(--space-4);
	}

	.lede {
		margin: 0 0 var(--space-24);
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.busy {
		padding: var(--space-16) 0;
	}

	@media (max-width: 480px) {
		.steps ol {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--space-8);
		}
	}

	@media (min-width: 640px) {
		.wizard-page {
			padding: var(--space-48) var(--space-24);
		}

		.wizard-card {
			padding: var(--space-32);
		}

		h1 {
			font-size: var(--font-size-32);
		}
	}

	@media (min-width: 1024px) {
		.wizard-page {
			padding: var(--space-64) var(--space-32);
		}
	}
</style>
