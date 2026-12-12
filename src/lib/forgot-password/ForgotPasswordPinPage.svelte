<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { resolveForgotPasswordClient } from './client.js';
	import './forgot-password.css';

	let {
		storage = undefined,
		client = undefined,
		navigate = defaultNavigate
	}: {
		storage?: StorageLike | null;
		/** Client public injecté (tests) ; `undefined` = dernier serveur connu. */
		client?: JellyfinApiClient | null;
		navigate?: (hash: string) => void;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() =>
		client === undefined ? resolveForgotPasswordClient({ storage }) : client
	);

	let pin = $state('');
	let submitting = $state(false);
	let error = $state<'required' | 'invalid' | 'request' | null>(null);
	let usersReset = $state<readonly string[] | null>(null);

	let pinInput = $state<HTMLInputElement | null>(null);
	let notice = $state<HTMLDivElement | null>(null);

	const noServer = $derived(resolvedClient === null);

	function defaultNavigate(hash: string): void {
		if (typeof window === 'undefined') return;
		window.location.hash = hash;
	}

	function cancel(): void {
		if (typeof window !== 'undefined' && window.history.length > 1) {
			window.history.back();
			return;
		}
		navigate('#/login');
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (submitting || !resolvedClient) return;

		const code = pin.trim();
		if (code.length === 0) {
			error = 'required';
			await tick();
			pinInput?.focus();
			return;
		}

		error = null;
		submitting = true;

		try {
			const result = await resolvedClient.forgotPasswordPin(code);
			if (result.Success === true) {
				usersReset = result.UsersReset ?? [];
				await tick();
				notice?.focus();
			} else {
				error = 'invalid';
				await tick();
				pinInput?.focus();
			}
		} catch {
			error = 'request';
		} finally {
			submitting = false;
		}
	}

	onMount(() => {
		pinInput?.focus();
	});
</script>

<div class="forgot-page" data-testid="forgot-password-pin-page">
	<section class="forgot-panel" aria-labelledby="forgot-password-pin-title">
		<h1 id="forgot-password-pin-title" class="forgot-title">{i18n.t('HeaderPasswordReset')}</h1>

		{#if noServer}
			<div class="forgot-notice error" role="alert" data-testid="forgot-password-pin-no-server">
				<p>{i18n.t('App.ForgotPasswordNoServer')}</p>
			</div>
			<a class="forgot-link" href="#/selectserver">{i18n.t('App.LoginAddServer')}</a>
			<a class="forgot-link" href="#/login">{i18n.t('App.ForgotPasswordBackToLogin')}</a>
		{:else if usersReset}
			<div
				class="forgot-notice"
				role="status"
				tabindex="-1"
				bind:this={notice}
				data-testid="forgot-password-pin-success"
			>
				<p>{i18n.t('MessagePasswordResetForUsers')}</p>
				{#if usersReset.length > 0}
					<ul class="forgot-list">
						{#each usersReset as user (user)}
							<li>{user}</li>
						{/each}
					</ul>
				{/if}
			</div>
			<div class="forgot-actions">
				<button class="forgot-primary" type="button" onclick={() => navigate('#/login')}>
					{i18n.t('ButtonOk')}
				</button>
			</div>
		{:else}
			<p class="forgot-help">{i18n.t('MessageForgotPasswordPinReset')}</p>

			{#if error}
				<div class="forgot-notice error" role="alert" data-testid="forgot-password-pin-error">
					{#if error === 'required'}
						<p>{i18n.t('App.ForgotPasswordPinRequired')}</p>
					{:else if error === 'invalid'}
						<p>{i18n.t('MessageInvalidForgotPasswordPin')}</p>
					{:else}
						<p>{i18n.t('App.ForgotPasswordRequestError')}</p>
					{/if}
				</div>
			{/if}

			<form class="forgot-form" novalidate onsubmit={(event) => void submit(event)}>
				<div class="forgot-field">
					<label for="forgot-password-pin">{i18n.t('LabelPasswordRecoveryPinCode')}</label>
					<input
						id="forgot-password-pin"
						bind:this={pinInput}
						bind:value={pin}
						type="text"
						name="pin"
						autocomplete="one-time-code"
						autocapitalize="off"
						spellcheck="false"
						inputmode="numeric"
						aria-invalid={error ? 'true' : undefined}
						aria-describedby={error ? 'forgot-password-pin-error' : undefined}
						disabled={submitting}
					/>
				</div>

				<div class="forgot-actions">
					<button class="forgot-primary" type="submit" disabled={submitting} aria-busy={submitting}>
						{submitting ? i18n.t('App.LoginLoading') : i18n.t('ButtonSubmit')}
					</button>
					<button class="forgot-secondary" type="button" disabled={submitting} onclick={cancel}>
						{i18n.t('ButtonCancel')}
					</button>
				</div>
			</form>

			<a class="forgot-link" href="#/login">{i18n.t('App.ForgotPasswordBackToLogin')}</a>
		{/if}
	</section>
</div>
