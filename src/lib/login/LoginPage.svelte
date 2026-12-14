<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import {
		createJellyfinApiClient,
		isApiError,
		type CreateApiClientOptions,
		type JellyfinApiClient
	} from '#lib/api/index.js';
	import { readBrandingSettings, splashscreenUrl } from '#lib/branding/model.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		resolveServers,
		sameOriginAddress,
		type SameOriginProvider,
		type StorageLike
	} from '#lib/connection/index.js';
	import type { StoredServer } from '#lib/connection/types.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { detectLayoutMode } from '#lib/layout/detect.js';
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

	type QuickConnectPhase = 'idle' | 'starting' | 'waiting' | 'authorizing' | 'error';
	type QuickConnectErrorKind = 'disabled' | 'expired' | 'unreachable' | 'unknown';

	/** TV ou grand écran : la connexion rapide arrive avant le mot de passe. */
	function isQuickConnectPriority(): boolean {
		if (typeof window === 'undefined') return false;
		return detectLayoutMode(window.innerWidth, navigator.userAgent) === 'tv';
	}

	let {
		session = getSessionStore(),
		query = readLoginQuery(),
		navigate = defaultNavigate,
		storage = defaultStorage(),
		sameOrigin = sameOriginAddress,
		createClient = createJellyfinApiClient,
		preferQuickConnect = isQuickConnectPriority(),
		quickConnectPollMs = 2_500
	}: {
		session?: SessionStore;
		query?: Readonly<Record<string, unknown>>;
		navigate?: (hash: string, options?: LoginNavigateOptions) => void;
		storage?: StorageLike | null;
		/** Découverte de première visite (tests, aperçu) ; lire `window.location` par défaut. */
		sameOrigin?: SameOriginProvider;
		/** Fabrique de client API (tests) ; le client réel par défaut. */
		createClient?: (options: CreateApiClientOptions) => JellyfinApiClient;
		/** Force la priorité de la connexion rapide (TV / grands écrans). */
		preferQuickConnect?: boolean;
		/** Intervalle de polling de `/QuickConnect/Connect` (tests). */
		quickConnectPollMs?: number;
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

	// Repli de première visite : quand le client est servi par le serveur (`/web`),
	// `resolveServers` valide l'origine et la mémorise — l'utilisateur n'a aucune
	// URL à saisir. Un serveur déjà mémorisé garde la main.
	const initialServer = untrack(resolveServer);
	let server = $state<StoredServer | null>(initialServer);
	let bootstrapping = $state(false);
	let bootstrapPromise: Promise<void> | null = null;
	let serverName = $state<string | null>(initialServer?.Name ?? null);
	let splashUrl = $state<string | null>(null);
	let loginDisclaimer = $state('');
	let recent = $state<readonly { readonly Id: string; readonly Name: string }[]>([]);

	const hasServer = $derived(server !== null);
	const signedIn = $derived(session.status === 'signedIn');

	// Connexion rapide (TV, console) : un code à six chiffres approuvé depuis un
	// téléphone déjà connecté, sans saisir de mot de passe à la télécommande.
	let quickConnectPhase = $state<QuickConnectPhase>('idle');
	let quickConnectCode = $state('');
	let quickConnectError = $state<QuickConnectErrorKind | null>(null);
	let quickConnectBusy = $derived(
		quickConnectPhase === 'starting' || quickConnectPhase === 'authorizing'
	);
	let quickConnectTimer: ReturnType<typeof setTimeout> | null = null;
	// Une annulation (ou un redémarrage) invalide les réponses/pollings en vol.
	let quickConnectGeneration = 0;

	const quickConnectErrorView = $derived.by(() => {
		switch (quickConnectError) {
			case 'disabled':
				return i18n.t('App.QuickConnectLoginDisabled');
			case 'expired':
				return i18n.t('App.QuickConnectLoginExpired');
			case 'unreachable':
				return i18n.t('App.QuickConnectLoginUnreachable');
			case 'unknown':
			default:
				return i18n.t('App.QuickConnectLoginError');
		}
	});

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
			const client = createClient({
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

	function quickConnectClient(target: StoredServer): JellyfinApiClient | null {
		const address = getServerAddress(target);
		if (!address) return null;

		return createClient({
			baseUrl: address,
			deviceInfo: { id: readDeviceId(storage), name: DEVICE_NAME },
			retry: { maxRetries: 0, delayMs: 0 },
			timeoutMs: 8_000
		});
	}

	function classifyQuickConnectError(caught: unknown): QuickConnectErrorKind {
		if (!isApiError(caught)) return 'unknown';

		switch (caught.kind) {
			case 'unauthorized':
				// Connexion rapide désactivée côté serveur (`QuickConnectNotActive`).
				return 'disabled';
			case 'notFound':
				return 'expired';
			case 'network':
			case 'timeout':
				return 'unreachable';
			case 'server':
				return (caught.status ?? 0) >= 500 ? 'unreachable' : 'unknown';
			default:
				return 'unknown';
		}
	}

	function clearQuickConnectTimer(): void {
		if (quickConnectTimer !== null) clearTimeout(quickConnectTimer);
		quickConnectTimer = null;
	}

	function scheduleQuickConnectPoll(
		client: JellyfinApiClient,
		secret: string,
		generation: number
	): void {
		clearQuickConnectTimer();
		quickConnectTimer = setTimeout(
			() => void pollQuickConnect(client, secret, generation),
			quickConnectPollMs
		);
	}

	async function finishQuickConnect(secret: string, generation: number): Promise<void> {
		quickConnectPhase = 'authorizing';

		try {
			const user = await session.loginWithQuickConnect(secret);
			if (generation !== quickConnectGeneration) return;

			const serverId = session.serverId ?? server?.Id;
			writeRememberMe(remember, storage);
			rememberRecentUser(serverId, { Id: user.id, Name: user.name || username }, storage);
			if (!remember) clearPersistedToken(serverId, storage);

			navigate(resolveLoginTarget(query) ?? LOGIN_HOME);
		} catch (caught) {
			if (generation !== quickConnectGeneration) return;

			quickConnectError =
				isSessionError(caught) && caught.kind === 'unreachable' ? 'unreachable' : 'unknown';
			quickConnectPhase = 'error';
		}
	}

	async function pollQuickConnect(
		client: JellyfinApiClient,
		secret: string,
		generation: number
	): Promise<void> {
		if (generation !== quickConnectGeneration) return;

		try {
			const state = await client.connectQuickConnect(secret);
			if (generation !== quickConnectGeneration) return;

			if (state.Authenticated === true) {
				await finishQuickConnect(secret, generation);
				return;
			}

			scheduleQuickConnectPoll(client, secret, generation);
		} catch (caught) {
			if (generation !== quickConnectGeneration) return;

			quickConnectError = classifyQuickConnectError(caught);
			quickConnectPhase = 'error';
		}
	}

	async function startQuickConnect(): Promise<void> {
		if (!server || quickConnectBusy || quickConnectPhase === 'waiting') return;

		const client = quickConnectClient(server);
		if (!client) {
			quickConnectError = 'unreachable';
			quickConnectPhase = 'error';
			return;
		}

		const generation = ++quickConnectGeneration;
		clearQuickConnectTimer();
		quickConnectError = null;
		quickConnectCode = '';
		quickConnectPhase = 'starting';

		try {
			const result = await client.initiateQuickConnect();
			if (generation !== quickConnectGeneration) return;
			if (!result.Secret || !result.Code) throw new Error('Quick Connect incomplet.');

			quickConnectCode = result.Code;
			quickConnectPhase = 'waiting';
			scheduleQuickConnectPoll(client, result.Secret, generation);
		} catch (caught) {
			if (generation !== quickConnectGeneration) return;

			quickConnectError = classifyQuickConnectError(caught);
			quickConnectPhase = 'error';
		}
	}

	function cancelQuickConnect(): void {
		quickConnectGeneration += 1;
		clearQuickConnectTimer();
		quickConnectPhase = 'idle';
		quickConnectCode = '';
		quickConnectError = null;
	}

	/**
	 * Découvre le serveur qui sert ce document (`/web`) et le mémorise. Sans
	 * candidat, l'écran garde l'invite « aucun serveur configuré ».
	 */
	async function bootstrapServer(): Promise<void> {
		if (server) return;

		bootstrapping = true;
		try {
			await resolveServers({ storage, persist: true, sameOrigin });
		} catch {
			// Une découverte en échec n'empêche pas la saisie manuelle.
		} finally {
			bootstrapping = false;
		}

		const discovered = getLastUsedServer(readCredentials(storage));
		if (!discovered || server) return;

		server = discovered;
		serverName = discovered.Name ?? serverName;
		recent = readRecentUsers(discovered.Id, storage);
		void loadBranding(discovered);
		if (preferQuickConnect) void startQuickConnect();
	}

	async function onSubmit(event: Event): Promise<void> {
		event.preventDefault();
		if (submitting) return;

		// Un formulaire très rapide ne doit pas perdre la découverte en cours.
		if (!server && bootstrapPromise) await bootstrapPromise;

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
			if (preferQuickConnect) void startQuickConnect();
		} else {
			bootstrapPromise = bootstrapServer();
		}

		void redirectIfSignedIn();

		return () => {
			quickConnectGeneration += 1;
			clearQuickConnectTimer();
		};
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
					<span class="server-name">
						{serverName ??
							(bootstrapping ? i18n.t('App.SelectServerDiscovering') : i18n.t('App.LoginServerFallback'))}
					</span>
				</p>
			</div>
		</header>

		{#if signedIn}
			<p class="state" role="status">{i18n.t('App.LoadingSession')}</p>
		{:else}
			<h1 id="login-title">{i18n.t('HeaderPleaseSignIn')}</h1>

			{#if !hasServer && !bootstrapping}
				<div class="notice" role="status">
					<p>{i18n.t('App.LoginNoServer')}</p>
					<a class="text-link" href="#/selectserver">{i18n.t('App.LoginAddServer')}</a>
				</div>
			{/if}

			{#if hasServer}
				{#if quickConnectPhase === 'idle'}
					<button
						type="button"
						class="quick-connect"
						data-testid="quick-connect-start"
						onclick={() => void startQuickConnect()}
					>
						<svg
							viewBox="0 0 24 24"
							width="18"
							height="18"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
							focusable="false"
						>
							<rect x="4" y="3" width="16" height="18" rx="3" />
							<path d="M9 8h6M9 12h6M9 16h3" />
						</svg>
						{i18n.t('App.QuickConnectLoginButton')}
					</button>
				{:else}
					<section class="quick-panel" aria-labelledby="quick-connect-title">
						<h2 id="quick-connect-title">{i18n.t('App.QuickConnectLoginHeading')}</h2>

						{#if quickConnectPhase === 'error'}
							<p class="quick-error" role="alert">{quickConnectErrorView}</p>
							<div class="quick-actions">
								<button
									type="button"
									class="quick-primary"
									onclick={() => void startQuickConnect()}
								>
									{i18n.t('App.Retry')}
								</button>
								<button type="button" class="quick-secondary" onclick={cancelQuickConnect}>
									{i18n.t('ButtonCancel')}
								</button>
							</div>
						{:else}
							<p class="quick-hint">{i18n.t('App.QuickConnectLoginHint')}</p>

							{#if quickConnectPhase === 'waiting'}
								<p class="quick-code-label">{i18n.t('App.QuickConnectLoginCodeLabel')}</p>
								<p class="quick-code" data-testid="quick-connect-code">{quickConnectCode}</p>
								<p class="quick-status" role="status">{i18n.t('App.QuickConnectLoginWaiting')}</p>
								<button type="button" class="quick-secondary" onclick={cancelQuickConnect}>
									{i18n.t('App.QuickConnectLoginCancel')}
								</button>
							{:else if quickConnectPhase === 'authorizing'}
								<p class="quick-status" role="status">{i18n.t('App.QuickConnectLoginAuthorized')}</p>
							{:else}
								<p class="quick-status" role="status">{i18n.t('App.QuickConnectLoginStarting')}</p>
							{/if}
						{/if}
					</section>
				{/if}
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
		overflow: hidden;
		background:
			radial-gradient(
				60% 55% at 12% 8%,
				color-mix(in srgb, var(--sf-aurora-coral) 26%, transparent),
				transparent 68%
			),
			radial-gradient(
				55% 50% at 88% 12%,
				color-mix(in srgb, var(--sf-aurora-violet) 30%, transparent),
				transparent 72%
			),
			radial-gradient(
				65% 55% at 50% 105%,
				color-mix(in srgb, var(--sf-aurora-indigo) 24%, transparent),
				transparent 72%
			),
			linear-gradient(160deg, var(--color-surface) 0%, var(--color-bg) 72%);
	}

	.backdrop::before,
	.backdrop::after {
		position: absolute;
		border-radius: 50%;
		filter: blur(56px);
		opacity: 0.55;
		pointer-events: none;
		content: '';
		animation: sf-breathe 18s var(--sf-ease-out) infinite alternate;
	}

	.backdrop::before {
		top: -24vmax;
		left: -16vmax;
		width: 48vmax;
		height: 48vmax;
		background: radial-gradient(
			circle,
			color-mix(in srgb, var(--sf-aurora-coral) 42%, transparent),
			transparent 66%
		);
	}

	.backdrop::after {
		right: -18vmax;
		bottom: -26vmax;
		width: 52vmax;
		height: 52vmax;
		background: radial-gradient(
			circle,
			color-mix(in srgb, var(--sf-aurora-violet) 46%, transparent),
			transparent 66%
		);
		animation-delay: -7s;
	}

	.backdrop.over-image::before,
	.backdrop.over-image::after {
		opacity: 0.24;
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
		max-width: 27rem;
		padding: var(--space-32) var(--space-24);
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-lg);
		background: color-mix(in srgb, var(--color-surface) 86%, transparent);
		box-shadow:
			var(--sf-shadow-soft),
			inset 0 1px 0 var(--sf-glass-highlight);
		animation: sf-rise var(--sf-dur-slow) var(--sf-ease-out) both;
	}

	@supports (backdrop-filter: blur(1px)) {
		.panel {
			background: color-mix(in srgb, var(--color-surface) 68%, transparent);
			backdrop-filter: blur(var(--sf-glass-blur)) saturate(140%);
		}
	}

	@media (prefers-reduced-transparency: reduce) {
		.panel {
			background: var(--color-surface);
			backdrop-filter: none;
		}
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
		width: calc(var(--control-min) + var(--space-12));
		height: calc(var(--control-min) + var(--space-12));
		flex: none;
		border-radius: var(--sf-radius-md);
		background: var(--sf-aurora-gradient);
		box-shadow: var(--sf-shadow-glow);
		color: var(--sf-aurora-ink);
		font-size: var(--font-size-32);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.brand-name {
		font-family: var(--sf-font-display);
		font-size: var(--font-size-24);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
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
		font-family: var(--sf-font-display);
		font-size: clamp(var(--font-size-32), 7vw, var(--font-size-40));
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		letter-spacing: -0.025em;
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
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-pill);
		background: color-mix(in srgb, var(--color-surface-raised) 76%, transparent);
		color: var(--color-text);
		cursor: pointer;
		text-align: left;
		transition:
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring);
	}

	.recent-user:hover {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		transform: translateY(-1px);
	}

	.recent-avatar {
		display: grid;
		place-items: center;
		width: var(--space-32);
		height: var(--space-32);
		flex: none;
		border-radius: 50%;
		background: var(--sf-aurora-gradient-soft);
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

	.quick-connect {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		width: 100%;
		min-height: var(--control-min);
		margin-bottom: var(--space-24);
		padding: 0 var(--space-16);
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-pill);
		background: color-mix(in srgb, var(--color-surface-raised) 76%, transparent);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
		transition:
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			background-color var(--sf-dur-fast) var(--sf-ease-out),
			transform var(--sf-dur-fast) var(--sf-ease-spring);
	}

	.quick-connect:hover {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
		transform: translateY(-1px);
	}

	.quick-panel {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-8);
		margin-bottom: var(--space-24);
		padding: var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
	}

	.quick-panel h2 {
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		text-transform: none;
		letter-spacing: 0;
	}

	.quick-hint,
	.quick-code-label {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.quick-code {
		margin: var(--space-4) 0;
		color: var(--color-text);
		font-size: var(--font-size-40);
		font-weight: var(--font-weight-bold);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.24em;
		line-height: 1.1;
	}

	.quick-status {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.quick-error {
		margin: 0;
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-accent);
		border-left-width: var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		font-size: var(--font-size-14);
	}

	.quick-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: var(--space-8);
	}

	.quick-primary,
	.quick-secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border-radius: var(--radius-sm);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.quick-primary {
		border: 1px solid var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.quick-primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.quick-secondary {
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.quick-secondary:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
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
		min-height: calc(var(--control-min) + var(--space-8));
		padding: 0 var(--space-16);
		border: 1px solid var(--sf-glass-border);
		border-radius: var(--sf-radius-sm);
		background: color-mix(in srgb, var(--color-bg) 56%, transparent);
		color: var(--color-text);
		font: inherit;
		transition:
			border-color var(--sf-dur-fast) var(--sf-ease-out),
			box-shadow var(--sf-dur-fast) var(--sf-ease-out),
			background-color var(--sf-dur-fast) var(--sf-ease-out);
	}

	.field input:hover {
		border-color: var(--color-accent);
	}

	.field input:focus {
		border-color: var(--color-accent);
		background: var(--color-bg);
		box-shadow: 0 0 0 4px var(--color-accent-soft);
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
		min-height: calc(var(--control-min) + var(--space-8));
		padding: 0 var(--space-16);
		border: 0;
		border-radius: var(--sf-radius-pill);
		background: var(--sf-aurora-cta);
		box-shadow: 0 12px 32px color-mix(in srgb, var(--sf-aurora-violet) 32%, transparent);
		color: var(--sf-aurora-ink);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
		transition:
			transform var(--sf-dur-fast) var(--sf-ease-spring),
			box-shadow var(--sf-dur-fast) var(--sf-ease-out),
			filter var(--sf-dur-fast) var(--sf-ease-out);
	}

	.submit:hover:not(:disabled) {
		filter: brightness(1.06);
		transform: translateY(-1px);
		box-shadow: 0 18px 42px color-mix(in srgb, var(--sf-aurora-violet) 38%, transparent);
	}

	.submit:active:not(:disabled) {
		transform: translateY(0) scale(0.99);
	}

	.submit:disabled {
		border: 1px solid var(--color-border);
		background: var(--color-surface-raised);
		box-shadow: none;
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

	@media (min-width: 1920px) {
		.quick-connect,
		.quick-primary,
		.quick-secondary {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}

		.quick-code {
			font-size: var(--font-size-40);
		}
	}
</style>
