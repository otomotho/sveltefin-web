<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import { createJellyfinApiClient } from '#lib/api/index.js';
	import { readBrandingSettings, splashscreenUrl } from '#lib/branding/model.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import type { StoredServer } from '#lib/connection/types.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import {
		getSessionStore,
		isSessionError,
		type SessionErrorKind,
		type SessionStore
	} from '#lib/session/session.svelte.js';
	import { DEVICE_NAME, readDeviceId } from '#lib/session/device.js';

	import {
		clearPersistedToken,
		readRecentUsers,
		readRememberMe,
		rememberRecentUser,
		writeRememberMe
	} from './recents.js';
	import { LOGIN_HOME, readLoginQuery, resolveLoginTarget } from './target.js';

	// Marque invariante de l'application (nom propre, pas de copie d'interface).
	const BRAND_MARK = 'S';
	const BRAND_NAME = 'Sveltefin';

	interface LoginNavigateOptions {
		readonly replace?: boolean;
	}

	let {
		session = getSessionStore(),
		query = readLoginQuery(),
		navigate = defaultNavigate,
		storage = defaultStorage()
	}: {
		session?: SessionStore;
		query?: Readonly<Record<string, unknown>>;
		navigate?: (hash: string, options?: LoginNavigateOptions) => void;
		storage?: StorageLike | null;
	} = $props();

	const i18n = getI18nStore();

	let username = $state('');
	let password = $state('');
	let remember = $state(untrack(() => readRememberMe(storage)));
	let submitting = $state(false);
	let errorKind = $state<SessionErrorKind | 'unknown' | null>(null);

	let usernameInput = $state<HTMLInputElement | null>(null);
	let passwordInput = $state<HTMLInputElement | null>(null);
	let errorBox = $state<HTMLDivElement | null>(null);

	function resolveServer(): StoredServer | null {
		return getLastUsedServer(readCredentials(storage));
	}

	const server = resolveServer();
	let serverName = $state<string | null>(server?.Name ?? null);
	let splashUrl = $state<string | null>(null);
	let loginDisclaimer = $state('');
	let recent = $state<readonly { readonly Id: string; readonly Name: string }[]>([]);

	const hasServer = $derived(server !== null);
	const signedIn = $derived(session.status === 'signedIn');

	const errorView = $derived.by(() => {
		switch (errorKind) {
			case 'invalid-credentials':
				return { title: i18n.t('App.LoginErrorTitle'), message: i18n.t('MessageInvalidUser') };
			case 'account-disabled':
				return {
					title: i18n.t('App.LoginErrorTitle'),
					message: i18n.t('MessageUnauthorizedUser')
				};
			case 'password-policy':
				return {
					title: i18n.t('App.LoginErrorTitle'),
					message: i18n.t('App.LoginPasswordPolicy')
				};
			case 'unreachable':
				return {
					title: i18n.t('HeaderConnectionFailure'),
					message: i18n.t('MessageUnableToConnectToServer')
				};
			case 'no-server':
				return { title: i18n.t('App.LoginErrorTitle'), message: i18n.t('App.LoginNoServer') };
			case 'unknown':
				return { title: i18n.t('App.LoginErrorTitle'), message: i18n.t('App.LoginUnknownError') };
			default:
				return null;
		}
	});

	function defaultNavigate(hash: string, options: LoginNavigateOptions = {}): void {
		if (typeof window === 'undefined') return;

		if (options.replace) {
			// `replaceState` ne déclenche pas `hashchange` : le routeur resterait sur
			// #/login alors que l'URL a changé. `location.replace` sur un hash change
			// l'entrée d'historique et notifie l'application.
			window.location.replace(hash);
			return;
		}

		window.location.hash = hash;
	}

	function initials(name: string): string {
		return name
			.trim()
			.split(/\s+/)
			.slice(0, 2)
			.map((part) => part.charAt(0))
			.join('')
			.toUpperCase();
	}

	async function redirectIfSignedIn(): Promise<void> {
		if (session.status !== 'signedIn') {
			await session.restore();
		}

		if (session.status === 'signedIn') {
			navigate(LOGIN_HOME, { replace: true });
		}
	}

	async function loadBranding(target: StoredServer): Promise<void> {
		const address = getServerAddress(target);
		if (!address) return;

		try {
			const client = createJellyfinApiClient({
				baseUrl: address,
				deviceInfo: { id: readDeviceId(storage), name: DEVICE_NAME },
				retry: { maxRetries: 0, delayMs: 0 },
				timeoutMs: 4_000
			});
			// Les deux appels sont indépendants : un serveur qui refuse le branding
			// garde son nom public, et inversement. Le branding n'est jamais bloquant.
			const [info, branding] = await Promise.allSettled([
				client.getPublicSystemInfo(),
				client.getBrandingOptions()
			]);

			if (info.status === 'fulfilled' && info.value.ServerName) {
				serverName = info.value.ServerName;
			}

			if (branding.status === 'fulfilled') {
				const settings = readBrandingSettings(branding.value);
				loginDisclaimer = settings.loginDisclaimer;
				splashUrl = settings.splashscreenEnabled
					? splashscreenUrl(address, Date.now())
					: null;
			}
		} catch {
			// Le nom mémorisé reste affiché : le branding n'est jamais bloquant.
		}
	}

	async function chooseRecent(entry: {
		readonly Id: string;
		readonly Name: string;
	}): Promise<void> {
		username = entry.Name;
		await tick();
		passwordInput?.focus();
	}

	async function onSubmit(event: Event): Promise<void> {
		event.preventDefault();
		if (submitting) return;

		const name = username.trim();
		if (name.length === 0) {
			errorKind = 'invalid-credentials';
			usernameInput?.focus();
			return;
		}

		errorKind = null;
		submitting = true;

		try {
			const user = await session.login(name, password);
			const serverId = session.serverId ?? server?.Id;

			writeRememberMe(remember, storage);
			rememberRecentUser(serverId, { Id: user.id, Name: user.name || name }, storage);
			if (!remember) clearPersistedToken(serverId, storage);

			navigate(resolveLoginTarget(query) ?? LOGIN_HOME);
		} catch (caught) {
			errorKind = isSessionError(caught) ? caught.kind : 'unknown';
			password = '';
			await tick();
			errorBox?.focus();
		} finally {
			submitting = false;
		}
	}

	onMount(() => {
		usernameInput?.focus();

		if (server) {
			recent = readRecentUsers(server.Id, storage);
			void loadBranding(server);
		}

		void redirectIfSignedIn();
	});
</script>

<div class="login-page" data-testid="login-page">
	{#if splashUrl}
		<div class="splash" aria-hidden="false">
			<img
				src={splashUrl}
				alt={i18n.t('App.BrandingSplashscreenPreview')}
				onerror={() => (splashUrl = null)}
			/>
		</div>
	{/if}
	<div class="backdrop" class:over-image={splashUrl} aria-hidden="true"></div>

	<section class="panel" aria-labelledby="login-title">
		<header class="brand">
			<span class="brand-mark" aria-hidden="true">{BRAND_MARK}</span>
			<div class="brand-text">
				<span class="brand-name">{BRAND_NAME}</span>
				<p class="server-line">
					<span class="visually-hidden">{i18n.t('App.LoginServerLabel')} : </span>
					<span class="server-name">{serverName ?? i18n.t('App.LoginServerFallback')}</span>
				</p>
			</div>
		</header>

		{#if signedIn}
			<p class="state" role="status">{i18n.t('App.LoadingSession')}</p>
		{:else}
			<h1 id="login-title">{i18n.t('HeaderPleaseSignIn')}</h1>

			{#if !hasServer}
				<div class="notice" role="status">
					<p>{i18n.t('App.LoginNoServer')}</p>
					<a class="text-link" href="#/selectserver">{i18n.t('App.LoginAddServer')}</a>
				</div>
			{/if}

			{#if recent.length > 0}
				<section class="recents" aria-labelledby="recent-users-title">
					<h2 id="recent-users-title">{i18n.t('App.LoginRecentUsers')}</h2>
					<ul class="recent-list">
						{#each recent as entry (entry.Id)}
							<li>
								<button
									type="button"
									class="recent-user"
									aria-label={i18n.t('App.LoginUseAccount', [entry.Name])}
									onclick={() => void chooseRecent(entry)}
								>
									<span class="recent-avatar" aria-hidden="true">{initials(entry.Name)}</span>
									<span class="recent-name">{entry.Name}</span>
									<svg
										viewBox="0 0 24 24"
										width="16"
										height="16"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
										aria-hidden="true"
										focusable="false"
									>
										<rect x="5" y="11" width="14" height="9" rx="2" />
										<path d="M8 11V8a4 4 0 0 1 8 0v3" />
									</svg>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if errorView}
				<div id="login-error" class="alert" role="alert" tabindex="-1" bind:this={errorBox}>
					<strong>{errorView.title}</strong>
					<p>{errorView.message}</p>
				</div>
			{/if}

			<form
				class="login-form"
				aria-labelledby="login-title"
				aria-busy={submitting}
				onsubmit={(event) => void onSubmit(event)}
			>
				<div class="field">
					<label for="login-username">{i18n.t('LabelUser')}</label>
					<input
						id="login-username"
						bind:this={usernameInput}
						bind:value={username}
						type="text"
						name="username"
						autocomplete="username"
						autocapitalize="off"
						spellcheck="false"
						aria-invalid={errorView ? 'true' : undefined}
						aria-describedby={errorView ? 'login-error' : undefined}
						disabled={submitting}
					/>
				</div>

				<div class="field">
					<label for="login-password">{i18n.t('LabelPassword')}</label>
					<input
						id="login-password"
						bind:this={passwordInput}
						bind:value={password}
						type="password"
						name="password"
						autocomplete="current-password"
						aria-invalid={errorView ? 'true' : undefined}
						aria-describedby={errorView ? 'login-error' : undefined}
						disabled={submitting}
					/>
				</div>

				<label class="remember">
					<input type="checkbox" bind:checked={remember} disabled={submitting} />
					<span>{i18n.t('RememberMe')}</span>
				</label>

				<button type="submit" class="submit" disabled={submitting} aria-busy={submitting}>
					{submitting ? i18n.t('App.LoginLoading') : i18n.t('ButtonSignIn')}
				</button>

				{#if submitting}
					<p class="visually-hidden" role="status">{i18n.t('App.LoginLoading')}</p>
				{/if}
			</form>

			<nav class="secondary" aria-label={i18n.t('App.LoginSecondaryActions')}>
				<a class="text-link" href="#/forgotpassword">{i18n.t('ButtonForgotPassword')}</a>
				<a class="text-link" href="#/selectserver">{i18n.t('ButtonChangeServer')}</a>
			</nav>
		{/if}
	</section>

	{#if loginDisclaimer}
		<p class="disclaimer">{loginDisclaimer}</p>
	{/if}
</div>

<style>
	.login-page {
		position: relative;
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-16);
		width: 100%;
		min-height: 100vh;
		min-height: 100dvh;
		padding: var(--space-24) max(var(--space-16), var(--safe-area-right)) var(--space-24)
			max(var(--space-16), var(--safe-area-left));
		overflow-x: hidden;
	}

	.splash {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}

	.splash img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.backdrop {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(circle at 20% 0%, var(--color-accent-soft), transparent 55%),
			radial-gradient(circle at 100% 100%, var(--color-accent-soft), transparent 45%),
			linear-gradient(160deg, var(--color-surface) 0%, var(--color-bg) 70%);
	}

	/* L'image serveur reste lisible en fond : un voile aux couleurs du thème
	   garantit le contraste du texte posé par-dessus. */
	.backdrop.over-image {
		background:
			radial-gradient(
				circle at 20% 0%,
				color-mix(in srgb, var(--color-accent-soft) 72%, transparent),
				transparent 55%
			),
			linear-gradient(
				160deg,
				color-mix(in srgb, var(--color-bg) 76%, transparent) 0%,
				color-mix(in srgb, var(--color-bg) 90%, transparent) 100%
			);
	}

	.disclaimer {
		position: relative;
		z-index: 1;
		width: 100%;
		max-width: 26rem;
		margin: 0;
		padding: var(--space-8) var(--space-12);
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--color-surface) 88%, transparent);
		color: var(--color-text);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
		overflow-wrap: anywhere;
		text-align: center;
		white-space: pre-line;
	}

	.panel {
		position: relative;
		width: 100%;
		max-width: 26rem;
		padding: var(--space-32) var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.brand {
		display: flex;
		align-items: center;
		gap: var(--space-12);
		margin-bottom: var(--space-32);
	}

	.brand-mark {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-20);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.brand-name {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
	}

	.server-line {
		margin: 0;
		min-width: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.server-name {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h1 {
		margin: 0 0 var(--space-24);
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	h2 {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.recents {
		margin-bottom: var(--space-24);
	}

	.recent-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.recent-list li {
		flex: 1 1 8rem;
		min-width: 0;
	}

	.recent-user {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		width: 100%;
		min-height: var(--control-min);
		padding: var(--space-4) var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		cursor: pointer;
		text-align: left;
		transition:
			border-color var(--transition-fast),
			background-color var(--transition-fast);
	}

	.recent-user:hover {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}

	.recent-avatar {
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	.recent-name {
		min-width: 0;
		overflow: hidden;
		font-size: var(--font-size-14);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.recent-user svg {
		flex: none;
		margin-left: auto;
		color: var(--color-text-muted);
	}

	.notice {
		margin-bottom: var(--space-24);
		padding: var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
	}

	.notice p {
		margin: 0 0 var(--space-8);
	}

	.alert {
		margin-bottom: var(--space-24);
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

	.login-form {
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

	.field input {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
	}

	.field input:hover {
		border-color: var(--color-accent);
	}

	.field input:disabled {
		opacity: 0.7;
	}

	.remember {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		min-height: var(--control-min);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.remember input {
		width: var(--space-24);
		height: var(--space-24);
		flex: none;
		accent-color: var(--color-accent);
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

	.secondary {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4) var(--space-16);
		margin-top: var(--space-24);
		padding-top: var(--space-16);
		border-top: 1px solid var(--color-border);
	}

	.text-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		color: var(--color-accent-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
	}

	.text-link:hover {
		text-decoration: underline;
	}

	/* Sur le fond teinté du panneau d'information, l'accent ne tient pas AA
	   (axe : color-contrast sérieux). Le texte courant, souligné pour rester
	   identifiable sans la couleur, passe dans les deux thèmes. */
	.notice .text-link {
		color: var(--color-text);
		text-decoration: underline;
	}

	.state {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	@media (min-width: 640px) {
		.panel {
			max-width: 28rem;
			padding: var(--space-48) var(--space-32);
		}

		.login-page {
			padding-right: max(var(--space-24), var(--safe-area-right));
			padding-left: max(var(--space-24), var(--safe-area-left));
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.login-page {
			padding: var(--space-64) var(--space-32);
		}
	}
</style>
