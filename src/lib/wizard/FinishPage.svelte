<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { defaultWizardNavigate, WizardPageController } from './page.svelte.js';
	import { hashForStep } from './steps.js';
	import { getWizardStore, type WizardStore } from './store.svelte.js';
	import WizardAlert from './WizardAlert.svelte';
	import WizardFrame from './WizardFrame.svelte';
	import WizardNav from './WizardNav.svelte';

	let {
		client = undefined,
		store = getWizardStore(),
		navigate = defaultWizardNavigate,
		storage = undefined
	}: {
		client?: JellyfinApiClient | null;
		store?: WizardStore;
		navigate?: typeof defaultWizardNavigate;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	const page = untrack(() => new WizardPageController({
		step: 'wizard-finish',
		store,
		client,
		navigate,
		storage
	}));

	let finishButton = $state<HTMLDivElement | null>(null);

	const messageKey = $derived.by<string | null>(() => {
		const firstFieldError = Object.values(page.fieldErrors)[0];
		if (firstFieldError) return firstFieldError;
		if (page.errorKind === 'no-server') return 'App.WizardNoServer';
		if (page.errorKind === 'forbidden') return 'App.WizardForbidden';
		if (page.errorKind === 'request' || page.errorKind === 'unknown') {
			return 'App.WizardSaveFailed';
		}
		return null;
	});

	function back(): void {
		page.navigate(hashForStep('wizard-remoteaccess'));
	}

	async function finish(): Promise<void> {
		const saved = await page.run((current) => store.finish(current));
		if (saved) page.navigate('#/login', { replace: true });
	}

	onMount(() => {
		void page.boot();
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => Array.from(finishButton?.querySelectorAll('button') ?? []).at(-1)?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-finish"
	title={i18n.t('LabelYoureDone')}
	description={i18n.t('App.WizardCompletedPlain')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
	{/if}

	{#if page.status !== 'loading'}
		<div bind:this={finishButton}>
			<WizardNav
				busy={page.busy}
				onPrevious={back}
				nextType="button"
				nextLabel={i18n.t('LabelFinish')}
				onNext={() => void finish()}
			/>
		</div>
	{/if}
</WizardFrame>
{/if}
