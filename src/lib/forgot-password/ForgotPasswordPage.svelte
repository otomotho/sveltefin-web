<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient } from '#lib/api/index.js';
	import type { StorageLike } from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { resolveForgotPasswordClient } from './client.js';
	import './forgot-password.css';
	import { classifyForgotPasswordResult, type ForgotPasswordOutcome } from './model.js';

	let {
		storage = undefined,
		client = undefined,
		navigate = defaultNavigate,
		openUrl = defaultOpenUrl
	}: {
		storage?: StorageLike | null;
		/** Client public injecté (tests) ; `undefined` = dernier serveur connu. */
		client?: JellyfinApiClient | null;
		navigate?: (hash: string) => void;
		openUrl?: (url: string) => void;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() =>
		client === undefined ? resolveForgotPasswordClient({ storage }) : client
	);

	let username = $state('');
	let submitting = $state(false);
	let error = $state<'required' | 'request' | 'unknown' | null>(null);
	let outcome = $state<ForgotPasswordOutcome | null>(null);

	let usernameInput = $state<HTMLInputElement | null>(null);
	let notice = $state<HTMLDivElement | null>(null);

	const noServer = $derived(resolvedClient === null);

	const message = $derived.by(() => {
		if (!outcome) return null;

		switch (outcome.kind) {
			case 'contact-admin':
				return { text: i18n.t('MessageContactAdminToResetPassword'), pinFile: null };
			case 'in-network':
				return { text: i18n.t('MessageForgotPasswordInNetworkRequired'), pinFile: null };
			case 'pin-redirect':
				return { text: i18n.t('MessageForgotPasswordRedirect'), pinFile: null };
			case 'pin-file':
				return {
					text: `${i18n.t('MessageForgotPasswordFileCreated')} ${i18n.t('MessageForgotPasswordPinReset')}`,
					pinFile: outcome.pinFile
				};
			default:
				return null;
		}
	});

	function defaultNavigate(hash: string): void {
		if (typeof window === 'undefined') return;
		window.location.hash = hash;
	}

	function defaultOpenUrl(url: string): void {
		if (typeof window === 'undefined') return;
		window.open(url, '_blank', 'noopener');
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

		const name = username.trim();
		if (name.length === 0) {
			error = 'required';
			await tick();
			usernameInput?.focus();
			return;
		}

		error = null;
		submitting = true;

		try {
			const result = await resolvedClient.forgotPassword(name);
			const next = classifyForgotPasswordResult(result);

			if (next.kind === 'unknown') {
				error = 'unknown';
			} else {
				outcome = next;
				if (next.kind === 'pin-redirect') openUrl(next.url);
			}
		} catch {
			error = 'request';
		} finally {
			submitting = false;
			if (outcome) {
				await tick();
				notice?.focus();
			}
		}
	}

	function continueAfterResult(): void {
		navigate(outcome?.kind === 'pin-file' ? '#/forgotpasswordpin' : '#/login');
	}

	function retry(): void {
		error = null;
		usernameInput?.focus();
	}

	onMount(() => {
		usernameInput?.focus();
	});
</script>

<div class="forgot-page" data-testid="forgot-password-page">
	<section class="forgot-panel" aria-labelledby="forgot-password-title">
		<h1 id="forgot-password-title" class="forgot-title">{i18n.t('ButtonForgotPassword')}</h1>

		{#if noServer}
			<div class="forgot-notice error" role="alert" data-testid="forgot-password-no-server">
				<p>{i18n.t('App.ForgotPasswordNoServer')}</p>
			</div>
			<a class="forgot-link" href="#/selectserver">{i18n.t('App.LoginAddServer')}</a>
			<a class="forgot-link" href="#/login">{i18n.t('App.ForgotPasswordBackToLogin')}</a>
		{:else if outcome}
			<div
				class="forgot-notice"
				role="status"
				tabindex="-1"
				bind:this={notice}
				data-testid="forgot-password-success"
				data-outcome={outcome.kind}
			>
				<p>{message?.text}</p>
				{#if message?.pinFile}
					<p class="forgot-pin">{message.pinFile}</p>
				{/if}
			</div>
			<div class="forgot-actions">
				<button class="forgot-primary" type="button" onclick={continueAfterResult}>
					{i18n.t('ButtonOk')}
				</button>
			</div>
		{:else}
			<p class="forgot-help">{i18n.t('LabelForgotPasswordUsernameHelp')}</p>

			{#if error}
				<div class="forgot-notice error" role="alert" data-testid="forgot-password-error">
					{#if error === 'required'}
						<p>{i18n.t('App.ForgotPasswordUsernameRequired')}</p>
					{:else if error === 'unknown'}
						<p>{i18n.t('App.ForgotPasswordRequestError')}</p>
					{:else}
						<p>{i18n.t('App.ForgotPasswordRequestError')}</p>
					{/if}
					<button class="forgot-secondary" type="button" onclick={retry}>
						{i18n.t('ButtonOk')}
					</button>
				</div>
			{/if}

			<form class="forgot-form" novalidate onsubmit={(event) => void submit(event)}>
				<div class="forgot-field">
					<label for="forgot-password-username">{i18n.t('LabelUser')}</label>
					<input
						id="forgot-password-username"
						bind:this={usernameInput}
						bind:value={username}
						type="text"
						name="username"
						autocomplete="username"
						autocapitalize="off"
						spellcheck="false"
						aria-invalid={error ? 'true' : undefined}
						aria-describedby={error ? 'forgot-password-error' : 'forgot-password-help'}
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

			<p id="forgot-password-help" class="visually-hidden">
				{i18n.t('LabelForgotPasswordUsernameHelp')}
			</p>
			<a class="forgot-link" href="#/login">{i18n.t('App.ForgotPasswordBackToLogin')}</a>
		{/if}
	</section>
</div>
