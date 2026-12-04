<script lang="ts">
	/**
	 * Profil de l'utilisateur courant (#45).
	 *
	 * Référence : `jellyfin-web@6d967b1`, `apps/legacy/routes/user/userprofile.tsx`
	 * (+ `components/dashboard/users/UserPasswordForm.tsx`). L'écran se limite à
	 * l'identité (nom affiché, avatar) et au changement de mot de passe ; aucune
	 * liste de sessions ni réglage de préférences n'y figure dans la référence.
	 *
	 * Route utilisateur : pas de `DashboardShell`, le chrome vient de `AppShell`.
	 */
	import { onMount, tick, untrack } from 'svelte';

	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';
	import ConfirmDialog from '#lib/dashboard/plugins/ConfirmDialog.svelte';
	import { resolveUsersClient } from '#lib/dashboard/users/client.js';
	import PasswordPanel from '#lib/dashboard/users/PasswordPanel.svelte';
	import UserAvatar from '#lib/dashboard/users/UserAvatar.svelte';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import ErrorState from '#lib/ui/states/ErrorState.svelte';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { canDeleteAvatar, canUploadAvatar, isAvatarImage, requestedProfileUserId } from './model.js';
	import '../dashboard/users/forms.css';
	import './profile.css';

	const AVATAR_SIZE = 200;

	let {
		resolution,
		client: clientProp = undefined
	}: {
		resolution: MatchedResolution;
		client?: JellyfinApiClient | null;
	} = $props();

	const i18n = getI18nStore();
	const resolvedClient = untrack(() => resolveUsersClient(clientProp));
	const requestedId = $derived(requestedProfileUserId(resolution.rawQuery));

	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let profileUser = $state.raw<UserDto | null>(null);
	let currentUser = $state.raw<UserDto | null>(null);
	let previewUrl = $state<string | undefined>(undefined);
	let errorMessage = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let uploading = $state(false);
	let deleting = $state(false);
	let confirmingDelete = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);

	async function load(): Promise<void> {
		if (!resolvedClient) {
			status = 'error';
			return;
		}

		status = 'loading';
		errorMessage = null;
		try {
			const current = await resolvedClient.getCurrentUser();
			currentUser = current;
			profileUser =
				requestedId && requestedId !== current.Id
					? await resolvedClient.getUser(requestedId)
					: current;
			status = 'ready';
		} catch {
			status = 'error';
		}
	}

	/** Recharge le compte affiché pour récupérer le nouveau `PrimaryImageTag`. */
	async function refreshProfileUser(): Promise<void> {
		if (!resolvedClient || !currentUser) return;

		profileUser =
			requestedId && requestedId !== currentUser.Id
				? await resolvedClient.getUser(requestedId)
				: await resolvedClient.getCurrentUser();
	}

	onMount(() => {
		void load();
	});

	function chooseAvatar(): void {
		if (!fileInput) return;
		// Permet de rechoisir le même fichier après une erreur.
		fileInput.value = '';
		fileInput.click();
	}

	function readAsDataUrl(file: File): Promise<string> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(reader.error);
			reader.onabort = () => reject(reader.error ?? new Error('abort'));
			reader.onload = () => {
				if (typeof reader.result === 'string') resolve(reader.result);
				else reject(new Error('read'));
			};
			reader.readAsDataURL(file);
		});
	}

	function readErrorMessage(error: unknown): string {
		const name = (error as { name?: string } | null)?.name;
		if (name === 'NotFoundError') return i18n.t('FileNotFound');
		if (name === 'AbortError') return i18n.t('FileReadCancelled');
		return i18n.t('FileReadError');
	}

	async function onFileChange(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';

		if (!file || !resolvedClient || !profileUser?.Id) return;

		notice = null;
		errorMessage = null;

		if (!isAvatarImage(file)) {
			errorMessage = i18n.t('App.ProfileImageInvalid');
			return;
		}

		let preview: string;
		try {
			preview = await readAsDataUrl(file);
		} catch (error) {
			errorMessage = readErrorMessage(error);
			return;
		}

		previewUrl = preview;
		uploading = true;
		try {
			await resolvedClient.uploadUserImage(profileUser.Id, file);
			await refreshProfileUser();
			previewUrl = undefined;
			notice = i18n.t('App.ProfileImageUpdated');
		} catch {
			previewUrl = undefined;
			errorMessage = i18n.t('App.ProfileImageUploadError');
		} finally {
			uploading = false;
		}
	}

	async function confirmDelete(): Promise<void> {
		if (!resolvedClient || !profileUser?.Id) return;

		deleting = true;
		errorMessage = null;
		notice = null;
		// Peint l'état « en cours » du dialogue avant la requête réseau.
		await tick();
		try {
			await resolvedClient.deleteUserImage(profileUser.Id);
			await refreshProfileUser();
			notice = i18n.t('App.ProfileImageDeleted');
		} catch {
			errorMessage = i18n.t('App.ProfileImageDeleteError');
		} finally {
			deleting = false;
			confirmingDelete = false;
		}
	}
</script>

<div class="profile-page" data-testid="user-profile-page">
	<h1 class="visually-hidden">{i18n.t('Profile')}</h1>

	{#if status === 'loading'}
		<Loading variant="detail" rows={3} />
	{:else if status === 'error' || !profileUser}
		<ErrorState
			headingLevel={2}
			title={i18n.t('Profile')}
			message={i18n.t('App.ProfileLoadError')}
			onRetry={() => load()}
		/>
	{:else}
		<section class="identity" aria-labelledby="profile-username">
			<UserAvatar user={profileUser} client={resolvedClient} size={AVATAR_SIZE} src={previewUrl} />

			<div class="identity-text">
				<h2 id="profile-username" class="username">{profileUser.Name}</h2>

				{#if !uploading}
					{#if canDeleteAvatar(profileUser)}
						<button
							type="button"
							class="uf-button"
							disabled={deleting}
							onclick={() => (confirmingDelete = true)}
						>
							{i18n.t('DeleteImage')}
						</button>
					{:else if canUploadAvatar(currentUser, profileUser)}
						<button type="button" class="uf-button primary" onclick={chooseAvatar}>
							{i18n.t('ButtonAddImage')}
						</button>
					{/if}
				{/if}

				{#if notice}
					<p class="profile-notice" role="status">{notice}</p>
				{/if}
				{#if errorMessage}
					<p class="profile-error" role="alert">{errorMessage}</p>
				{/if}
			</div>

			<input
				class="visually-hidden"
				data-testid="profile-avatar-input"
				type="file"
				accept="image/*"
				tabindex="-1"
				aria-hidden="true"
				bind:this={fileInput}
				onchange={onFileChange}
			/>
		</section>

		<section class="password-section" aria-labelledby="profile-password-title">
			<h2 id="profile-password-title" class="section-title">{i18n.t('HeaderPassword')}</h2>
			<PasswordPanel client={resolvedClient} user={profileUser} />
		</section>
	{/if}
</div>

<ConfirmDialog
	open={confirmingDelete}
	title={i18n.t('DeleteImage')}
	message={i18n.t('DeleteImageConfirmation')}
	confirmLabel={i18n.t('DeleteImage')}
	busy={deleting}
	danger={true}
	onConfirm={confirmDelete}
	onCancel={() => (confirmingDelete = false)}
/>
