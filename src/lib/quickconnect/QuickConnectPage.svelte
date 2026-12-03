<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { createJellyfinApiClient, isApiError, type JellyfinApiClient } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { readLoginQuery } from '#lib/login/target.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore, type SessionStore } from '#lib/session/session.svelte.js';

	import { isCompleteCode, normalizeCode } from './code.js';

	interface UserOption {
		readonly Id: string;
		readonly Name: string;
	}

	type ErrorKind =
		'invalid-code' | 'unknown-code' | 'invalid-user' | 'disabled' | 'unreachable' | 'unknown';

	let {
		session = getSessionStore(),
		query = readLoginQuery(),
		storage = defaultStorage()
	}: {
		session?: SessionStore;
		query?: Readonly<Record<string, unknown>>;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();
	// Query lue une seule fois : la référence `?userId=` est figée au montage.
	const requestedUserId = untrack(() => (typeof query.userId === 'string' ? query.userId : ''));

	// Client et utilisateur courants sont résolus au montage : la page est
	// derrière la garde `user`, le jeton est donc présent.
	const { client, currentUser, isAdmin } = untrack(() => {
		const storageLike = storage === undefined ? defaultStorage() : storage;
		const credentials = readCredentials(storageLike);
		const server =
			credentials.Servers.find((entry) => entry.Id === session.serverId) ??
			getLastUsedServer(credentials);
		const baseUrl = server ? getServerAddress(server) : undefined;

		const resolved: JellyfinApiClient | null =
			server?.AccessToken && baseUrl
				? createJellyfinApiClient({
						baseUrl,
						accessToken: server.AccessToken,
						deviceInfo: { id: session.deviceId, name: DEVICE_NAME }
					})
				: null;

		const user = session.currentUser;

		return { client: resolved, currentUser: user, isAdmin: user?.isAdmin === true };
	});

	let code = $state('');
	let userId = $state(requestedUserId || currentUser?.id || '');
	let submitting = $state(false);
	let success = $state(false);
	let errorKind = $state<ErrorKind | null>(null);
	let users = $state<readonly UserOption[]>([]);
	let usersReady = $state(!isAdmin);

	let codeInput = $state<HTMLInputElement | null>(null);
	let errorBox = $state<HTMLDivElement | null>(null);

	const errorView = $derived.by(() => {
		switch (errorKind) {
			case 'invalid-code':
				return {
					title: i18n.t('App.QuickConnectErrorTitle'),
					message: i18n.t('QuickConnectInvalidCode')
				};
			case 'unknown-code':
				return {
					title: i18n.t('App.QuickConnectErrorTitle'),
					message: i18n.t('QuickConnectAuthorizeFail')
				};
			case 'invalid-user':
				return {
					title: i18n.t('App.QuickConnectErrorTitle'),
					message: i18n.t('App.QuickConnectUserError')
				};
			case 'disabled':
				return {
					title: i18n.t('App.QuickConnectDisabledTitle'),
					message: i18n.t('QuickConnectNotActive')
				};
			case 'unreachable':
				return {
					title: i18n.t('HeaderConnectionFailure'),
					message: i18n.t('MessageUnableToConnectToServer')
				};
			case 'unknown':
				return {
					title: i18n.t('App.QuickConnectErrorTitle'),
					message: i18n.t('App.QuickConnectAuthorizeError')
				};
			default:
				return null;
		}
	});

	const failed = $derived(errorView !== null);

	function pickUser(list: readonly UserOption[]): string {
		if (requestedUserId && list.some((entry) => entry.Id === requestedUserId)) {
			return requestedUserId;
		}
		if (currentUser && list.some((entry) => entry.Id === currentUser.id)) {
			return currentUser.id;
		}

		return list[0]?.Id ?? '';
	}

	async function loadUsers(): Promise<void> {
		if (client) {
			try {
				const list = await client.getUsers();
				users = list
					.filter((entry) => entry.Policy?.IsDisabled !== true)
					.map((entry) => ({ Id: entry.Id ?? '', Name: entry.Name ?? '' }))
					.filter((entry) => entry.Id.length > 0);
			} catch {
				// Sans la liste, l'administrateur autorise encore pour lui-même ; il
				// choisit un autre compte depuis les préférences si besoin.
				users = currentUser ? [{ Id: currentUser.id, Name: currentUser.name }] : [];
			}
		} else {
			users = currentUser ? [{ Id: currentUser.id, Name: currentUser.name }] : [];
		}

		usersReady = true;
		userId = pickUser(users);

		// Le formulaire vient d'apparaître (chargement de la liste) : la saisie
		// du code est le premier point d'entrée, comme sur un écran déjà prêt.
		await tick();
		codeInput?.focus();
	}

	function classify(caught: unknown): ErrorKind {
		if (!isApiError(caught)) return 'unknown';

		switch (caught.kind) {
			case 'notFound':
				return 'unknown-code';
			case 'unauthorized':
				return 'disabled';
			case 'network':
			case 'timeout':
				return 'unreachable';
			case 'server':
				if (caught.status === 403) return 'invalid-user';
				if ((caught.status ?? 0) >= 500) return 'unreachable';
				return 'unknown';
			default:
				return 'unknown';
		}
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (submitting) return;

		const normalized = normalizeCode(code);
		if (!isCompleteCode(normalized)) {
			errorKind = 'invalid-code';
			await tick();
			codeInput?.focus();
			return;
		}

		if (!client) {
			errorKind = 'unknown';
			return;
		}

		errorKind = null;
		submitting = true;

		try {
			await client.authorizeQuickConnect(normalized, userId || currentUser?.id);
			success = true;
		} catch (caught) {
			errorKind = classify(caught);
			await tick();
			errorBox?.focus();
		} finally {
			submitting = false;
		}
	}

	onMount(() => {
		codeInput?.focus();

		if (isAdmin) void loadUsers();
		else userId = pickUser(users);
	});

	// Le refus local ou l'échec serveur prend le focus, comme l'alerte du login.
	$effect(() => {
		if (failed && errorBox) errorBox.focus();
	});
</script>

<div class="quickconnect-page" data-testid="quickconnect-page">
	<h1 id="quickconnect-title" class="page-title">{i18n.t('QuickConnect')}</h1>

	<div class="content">
		{#if success}
			<section class="success" role="status">
				<p class="success-message">{i18n.t('QuickConnectAuthorizeSuccess')}</p>
				<a class="button-link" href="#/home">{i18n.t('GoHome')}</a>
			</section>
		{:else if !usersReady}
			<p class="state" role="status">{i18n.t('App.Loading')}</p>
		{:else}
			<p class="description">{i18n.t('QuickConnectDescription')}</p>

			{#if errorView}
				<div id="quickconnect-error" class="alert" role="alert" tabindex="-1" bind:this={errorBox}>
					<strong>{errorView.title}</strong>
					<p>{errorView.message}</p>
				</div>
			{/if}

			<form class="quickconnect-form" onsubmit={(event) => void onSubmit(event)}>
				{#if isAdmin}
					<div class="field">
						<label for="quickconnect-user">{i18n.t('LabelUser')}</label>
						<select
							id="quickconnect-user"
							value={userId}
							disabled={submitting}
							onchange={(event) => (userId = event.currentTarget.value)}
						>
							{#each users as option (option.Id)}
								<option value={option.Id}>{option.Name}</option>
							{/each}
						</select>
					</div>
				{/if}

				<div class="field">
					<label for="quickconnect-code">{i18n.t('LabelQuickConnectCode')}</label>
					<input
						id="quickconnect-code"
						bind:this={codeInput}
						bind:value={code}
						type="text"
						name="code"
						inputmode="numeric"
						maxlength="7"
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						aria-required="true"
						aria-invalid={errorView ? 'true' : undefined}
						aria-describedby={errorView ? 'quickconnect-error' : undefined}
						disabled={submitting}
					/>
				</div>

				<button type="submit" class="submit" disabled={submitting} aria-busy={submitting}>
					{submitting ? i18n.t('App.QuickConnectAuthorizing') : i18n.t('Authorize')}
				</button>
			</form>
		{/if}
	</div>
</div>

<style>
	.quickconnect-page {
		display: flex;
		flex-direction: column;
		gap: var(--space-24);
		width: 100%;
		max-width: var(--content-max);
		min-width: 0;
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) calc(var(--space-48) + var(--safe-area-bottom));
	}

	.page-title {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.content {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: 32rem;
		min-width: 0;
	}

	.description {
		max-width: 62ch;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.alert {
		padding: var(--space-12);
		border: 1px solid var(--color-accent);
		border-left-width: var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
	}

	.alert:focus {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.alert strong {
		display: block;
		margin-bottom: var(--space-4);
		font-size: var(--font-size-14);
	}

	.alert p {
		margin: 0;
		color: var(--color-text);
		font-size: var(--font-size-14);
	}

	.quickconnect-form {
		display: grid;
		gap: var(--space-16);
	}

	.field {
		display: grid;
		gap: var(--space-4);
	}

	.field label {
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.field input,
	.field select {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	.field input {
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.08em;
	}

	.field input:hover,
	.field select:hover {
		border-color: var(--color-accent);
	}

	.field input:disabled,
	.field select:disabled {
		opacity: 0.7;
	}

	.submit {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
		transition:
			background-color var(--transition-fast),
			color var(--transition-fast);
	}

	.submit:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.submit:disabled {
		border-color: var(--color-border);
		background: var(--color-surface-raised);
		color: var(--color-text-muted);
		cursor: progress;
	}

	.success {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-16);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.success-message {
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.button-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.button-link:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.state {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	@media (min-width: 640px) {
		.quickconnect-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.page-title {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.quickconnect-page {
			padding: var(--space-32) var(--space-32) calc(var(--space-64) + var(--safe-area-bottom));
		}
	}

	@media (min-width: 1920px) {
		.field input,
		.field select,
		.submit,
		.button-link {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
