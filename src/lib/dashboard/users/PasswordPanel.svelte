<script lang="ts">
	import { onMount } from 'svelte';

	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import {
		passwordChangePayload,
		passwordResetPayload,
		validatePasswordChange
	} from './index.js';
	import './forms.css';

	let {
		client,
		user
	}: {
		client: JellyfinApiClient | null;
		user: UserDto;
	} = $props();

	const i18n = getI18nStore();

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let canChangePassword = $state(false);
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let busy = $state(false);
	let notice = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let confirmingReset = $state(false);

	async function load(): Promise<void> {
		if (!client) {
			status = 'error';
			return;
		}

		status = 'loading';
		try {
			const currentUser = await client.getCurrentUser();
			canChangePassword =
				currentUser.Policy?.IsAdministrator === true ||
				user.Policy?.EnableUserPreferenceAccess === true;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	onMount(() => {
		void load();
	});

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		notice = null;
		errorMessage = null;

		if (!client || !user.Id) {
			errorMessage = i18n.t('App.UsersSaveError');
			return;
		}

		const validation = validatePasswordChange(
			newPassword,
			confirmPassword,
			user.Policy?.IsAdministrator === true
		);
		if (validation === 'mismatch') {
			errorMessage = i18n.t('PasswordMatchError');
			return;
		}
		if (validation === 'missing') {
			errorMessage = i18n.t('PasswordMissingSaveError');
			return;
		}

		busy = true;
		try {
			await client.updateUserPassword(
				user.Id,
				passwordChangePayload(currentPassword, newPassword)
			);
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			notice = i18n.t('PasswordSaved');
		} catch {
			errorMessage = `${i18n.t('HeaderLoginFailure')} — ${i18n.t('MessageInvalidUser')}`;
		} finally {
			busy = false;
		}
	}

	async function resetPassword(): Promise<void> {
		if (!client || !user.Id) return;

		busy = true;
		errorMessage = null;
		notice = null;
		try {
			await client.updateUserPassword(user.Id, passwordResetPayload());
			notice = i18n.t('PasswordResetComplete');
			confirmingReset = false;
		} catch {
			errorMessage = i18n.t('App.UsersSaveError');
			confirmingReset = false;
		} finally {
			busy = false;
		}
	}
</script>

{#if status === 'loading'}
	<Loading variant="text" rows={4} />
{:else if status === 'error'}
	<ErrorState
		headingLevel={2}
		title={i18n.t('HeaderPassword')}
		message={i18n.t('App.UsersFormLoadError')}
		onRetry={() => load()}
	/>
{:else}
	<div class="uf-panel" data-testid="user-password-panel">
		{#if notice}
			<p class="uf-notice" role="status">{notice}</p>
		{/if}
		{#if errorMessage}
			<p class="uf-error" role="alert">{errorMessage}</p>
		{/if}

		{#if canChangePassword}
			<form class="uf-form" onsubmit={save}>
				<div class="uf-field">
					<label class="uf-label" for="current-password">
						{i18n.t('LabelCurrentPassword')}
					</label>
					<input
						id="current-password"
						class="uf-input"
						type="password"
						autocomplete="current-password"
						bind:value={currentPassword}
					/>
				</div>

				<div class="uf-field">
					<label class="uf-label" for="new-password">{i18n.t('LabelNewPassword')}</label>
					<input
						id="new-password"
						class="uf-input"
						type="password"
						autocomplete="new-password"
						bind:value={newPassword}
					/>
				</div>

				<div class="uf-field">
					<label class="uf-label" for="confirm-password">
						{i18n.t('LabelNewPasswordConfirm')}
					</label>
					<input
						id="confirm-password"
						class="uf-input"
						type="password"
						autocomplete="new-password"
						bind:value={confirmPassword}
					/>
				</div>

				<div class="uf-actions">
					<button type="submit" class="uf-button primary" disabled={busy}>
						{i18n.t('SavePassword')}
					</button>
					{#if !user.Policy?.IsAdministrator}
						<button
							type="button"
							class="uf-button"
							disabled={busy}
							onclick={() => (confirmingReset = true)}
						>
							{i18n.t('ResetPassword')}
						</button>
					{/if}
				</div>
			</form>
		{:else}
			<p class="uf-help">{i18n.t('App.UsersPasswordDisabled')}</p>
		{/if}
	</div>
{/if}

{#if confirmingReset}
	<div class="uf-backdrop">
		<div
			class="uf-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="reset-password-title"
			tabindex="-1"
		>
			<h2 id="reset-password-title">{i18n.t('ResetPassword')}</h2>
			<p>{i18n.t('PasswordResetConfirmation')}</p>
			<div class="uf-dialog-actions">
				<button type="button" class="uf-button" onclick={() => (confirmingReset = false)}>
					{i18n.t('ButtonCancel')}
				</button>
				<button type="button" class="uf-button danger" disabled={busy} onclick={resetPassword}>
					{i18n.t('ResetPassword')}
				</button>
			</div>
		</div>
	</div>
{/if}
