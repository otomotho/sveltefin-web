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
		step: 'wizard-remoteaccess',
		store,
		client,
		navigate,
		storage
	}));

	let checkbox = $state<HTMLInputElement | null>(null);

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
		page.navigate(hashForStep('wizard-settings'));
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const saved = await page.run((current) => store.saveRemoteAccess(current));
		if (saved) page.navigate(hashForStep('wizard-finish'));
	}

	onMount(() => {
		void page.boot();
	});

	$effect(() => {
		if (page.status !== 'ready') return;
		void tick().then(() => checkbox?.focus());
	});
</script>

{#if !page.redirected}
<WizardFrame
	step="wizard-remoteaccess"
	title={i18n.t('HeaderConfigureRemoteAccess')}
	busy={page.status === 'loading'}
>
	{#if messageKey}
		<WizardAlert {messageKey} />
	{/if}

	{#if page.status !== 'loading'}
		<form class="wizard-form" aria-busy={page.busy} onsubmit={(event) => void onSubmit(event)}>
			<label class="wizard-check" for="wizard-remote-access">
				<input
					id="wizard-remote-access"
					bind:this={checkbox}
					type="checkbox"
					name="remoteAccess"
					checked={store.data.enableRemoteAccess}
					onchange={(event) =>
						store.patch({ enableRemoteAccess: event.currentTarget.checked })}
					disabled={page.busy}
				/>
				<span>{i18n.t('AllowRemoteAccess')}</span>
			</label>
			<p class="wizard-empty">{i18n.t('AllowRemoteAccessHelp')}</p>

			<WizardNav busy={page.busy} onPrevious={back} />
		</form>
	{/if}
</WizardFrame>
{/if}
