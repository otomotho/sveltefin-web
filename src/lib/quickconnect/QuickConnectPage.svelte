<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';

	import { createJellyfinApiClient, type AuthenticationResult } from '#lib/api/index.js';
	import {
		defaultStorage,
		getLastUsedServer,
		getServerAddress,
		readCredentials,
		type StorageLike
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { LOGIN_HOME, readLoginQuery, resolveLoginTarget } from '#lib/login/target.js';
	import { DEVICE_NAME } from '#lib/session/device.js';
	import { getSessionStore, type SessionStore } from '#lib/session/session.svelte.js';

	import { formatCode, spellCode } from './code.js';
	import { rememberQuickConnectSession } from './session.js';
	import {
		QuickConnectStore,
		defaultQuickConnectScheduler,
		type QuickConnectScheduler
	} from './store.svelte.js';

	// Marque invariante de l'application (même repère que le login).
	const BRAND_MARK = 'S';
	const BRAND_NAME = 'Sveltefin';

	interface NavigateOptions {
		readonly replace?: boolean;
	}

	let {
		session = getSessionStore(),
		query = readLoginQuery(),
		navigate = defaultNavigate,
		storage = defaultStorage(),
		scheduler = defaultQuickConnectScheduler,
		now = undefined
	}: {
		session?: SessionStore;
		query?: Readonly<Record<string, unknown>>;
		navigate?: (hash: string, options?: NavigateOptions) => void;
		storage?: StorageLike | null;
		scheduler?: QuickConnectScheduler;
		now?: () => number;
	} = $props();

	const i18n = getI18nStore();

	let titleElement = $state<HTMLElement | null>(null);
	let errorBox = $state<HTMLDivElement | null>(null);
	let canCopy = $state(false);
	// Code dont la copie vient d'aboutir : un nouveau code n'est donc plus annoncé
	// comme copié, sans timer ni effet de remise à zéro.
	let copiedCode = $state<string | null>(null);

	function defaultNavigate(hash: string, options: NavigateOptions = {}): void {
		if (typeof window === 'undefined') return;

		if (options.replace) {
			// `replaceState` ne déclenche pas `hashchange` : même choix que le login.
			window.location.replace(hash);
			return;
		}

		window.location.hash = hash;
	}

	// Server et client sont résolus au montage : une navigation ne doit pas
	// changer le serveur sous le code affiché.
	const { server, store } = untrack(() => {
		const storageLike = storage === undefined ? defaultStorage() : storage;
		const credentials = readCredentials(storageLike);
		const resolvedServer =
			(credentials.Servers.find((entry) => entry.Id === session.serverId) ??
				getLastUsedServer(credentials)) ||
			null;
		const baseUrl = resolvedServer ? getServerAddress(resolvedServer) : undefined;

		async function completeLogin(result: AuthenticationResult): Promise<void> {
			if (!resolvedServer) throw new Error('Serveur inconnu au moment de la connexion rapide.');

			const serverId = rememberQuickConnectSession(
				resolvedServer,
				result,
				storageLike,
				now ? now() : Date.now()
			);
			if (!serverId) throw new Error('Réponse de connexion rapide incomplète.');

			const user = await session.restore();
			if (!user) throw new Error('La session n’a pas pu être restaurée.');

			navigate(resolveLoginTarget(query) ?? LOGIN_HOME);
		}

		const client =
			resolvedServer && baseUrl
				? createJellyfinApiClient({
						baseUrl,
						deviceInfo: { id: session.deviceId, name: DEVICE_NAME },
						// Le polling gère lui-même ses reprises (plafonnées) : pas de
						// retry implicite dans le pipeline de la couche API.
						retry: { maxRetries: 0, delayMs: 0 },
						timeoutMs: 8_000
					})
				: null;

		return {
			server: resolvedServer,
			store: new QuickConnectStore({
				client,
				onApproved: completeLogin,
				scheduler,
				now
			})
		};
	});

	const serverName = server?.Name ?? null;

	const errorView = $derived.by(() => {
		switch (store.phase) {
			case 'expired':
				return {
					title: i18n.t('App.QuickConnectExpiredTitle'),
					message: i18n.t('App.QuickConnectExpiredHelp'),
					retry: true
				};
			case 'refused':
				return {
					title: i18n.t('App.QuickConnectRefusedTitle'),
					message: i18n.t('QuickConnectDeactivated'),
					retry: true
				};
			case 'disabled':
				return {
					title: i18n.t('App.QuickConnectDisabledTitle'),
					message: i18n.t('QuickConnectNotActive'),
					retry: true
				};
			case 'error':
				if (store.failure === 'unavailable') {
					return { title: i18n.t('App.LoginErrorTitle'), message: i18n.t('App.LoginNoServer') };
				}
				if (store.failure === 'network') {
					return {
						title: i18n.t('HeaderConnectionFailure'),
						message: i18n.t('MessageUnableToConnectToServer'),
						retry: true
					};
				}
				return {
					title: i18n.t('App.LoginErrorTitle'),
					message: i18n.t('App.LoginUnknownError'),
					retry: true
				};
			default:
				return null;
		}
	});

	const announcement = $derived.by(() => {
		switch (store.phase) {
			case 'initiating':
				return i18n.t('App.QuickConnectInitiating');
			case 'authenticating':
				return i18n.t('App.LoginLoading');
			case 'waiting':
				if (store.code !== null && copiedCode === store.code) {
					return i18n.t('App.QuickConnectCopied');
				}
				return store.code
					? i18n.t('QuickConnectAuthorizeCode', [spellCode(store.code)])
					: i18n.t('App.QuickConnectWaiting');
			default:
				return '';
		}
	});

	const waitingLabel = $derived(
		store.phase === 'authenticating'
			? i18n.t('App.LoginLoading')
			: i18n.t('App.QuickConnectWaiting')
	);

	const failed = $derived(errorView !== null);

	async function copyCode(): Promise<void> {
		const code = store.code;
		if (!code) return;

		try {
			await navigator.clipboard?.writeText(code);
			copiedCode = code;
		} catch {
			// Presse-papiers refusé : le code reste lisible et sélectionnable à la main.
		}
	}

	async function boot(): Promise<void> {
		titleElement?.focus();

		// Un utilisateur déjà connecté n'a pas besoin d'un code : même renvoi que
		// l'écran de connexion.
		await session.restore();
		if (session.status === 'signedIn') {
			navigate(LOGIN_HOME, { replace: true });
			return;
		}

		await store.start();
	}

	onMount(() => {
		canCopy =
			typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function';
		void boot();
	});

	$effect(() => {
		if (failed && errorBox) errorBox.focus();
	});

	onDestroy(() => {
		store.dispose();
	});
</script>

<div class="quickconnect-page" data-testid="quickconnect-page">
	<div class="backdrop" aria-hidden="true"></div>

	<section class="panel" aria-labelledby="quickconnect-title">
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

		<h1 id="quickconnect-title" tabindex="-1" bind:this={titleElement}>
			{i18n.t('QuickConnect')}
		</h1>

		{#if errorView}
			<div
				class="alert"
				role="alert"
				tabindex="-1"
				bind:this={errorBox}
				data-testid="quickconnect-error"
			>
				<strong>{errorView.title}</strong>
				<p>{errorView.message}</p>
			</div>

			<div class="actions">
				{#if errorView.retry}
					<button type="button" class="primary" onclick={() => void store.start()}>
						{i18n.t('App.Retry')}
					</button>
				{/if}
				<a class="text-link" href="#/login">{i18n.t('ButtonCancel')}</a>
			</div>
		{:else if store.phase === 'success'}
			<p class="state" role="status">
				{i18n.t('App.QuickConnectSuccess')}
			</p>
		{:else}
			<p class="field-label">{i18n.t('LabelQuickConnectCode')}</p>

			{#if store.code}
				<p class="code" data-testid="quickconnect-code" aria-hidden="true">
					{formatCode(store.code)}
				</p>
				<p class="instruction">
					{i18n.t('App.QuickConnectHelp')}
				</p>
			{:else}
				<p class="state" data-testid="quickconnect-initiating">
					{i18n.t('App.QuickConnectInitiating')}
				</p>
			{/if}

			<p class="waiting">
				<span class="dot" aria-hidden="true"></span>
				{waitingLabel}
			</p>

			<div class="actions">
				{#if store.code && canCopy}
					<button type="button" class="secondary" onclick={() => void copyCode()}>
						{i18n.t('App.QuickConnectCopy')}
					</button>
				{/if}
				<a class="text-link" href="#/login">{i18n.t('ButtonCancel')}</a>
			</div>
		{/if}

		<p class="visually-hidden" role="status" data-testid="quickconnect-announcement">
			{announcement}
		</p>
	</section>
</div>

<style>
	.quickconnect-page {
		position: relative;
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 100vh;
		min-height: 100dvh;
		padding: var(--space-24) max(var(--space-16), var(--safe-area-right)) var(--space-24)
			max(var(--space-16), var(--safe-area-left));
		overflow-x: hidden;
	}

	.backdrop {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(circle at 20% 0%, var(--color-accent-soft), transparent 55%),
			radial-gradient(circle at 100% 100%, var(--color-accent-soft), transparent 45%),
			linear-gradient(160deg, var(--color-surface) 0%, var(--color-bg) 70%);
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

	h1:focus {
		outline: none;
	}

	.field-label {
		margin: 0 0 var(--space-8);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.code {
		margin: 0;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-size: var(--font-size-40);
		font-weight: var(--font-weight-bold);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.08em;
		line-height: var(--line-height-tight);
		text-align: center;
		/* Le code est destiné à être recopié : un clic sélectionne les six chiffres. */
		user-select: all;
	}

	.instruction {
		margin: var(--space-12) 0 0;
		color: var(--color-text);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.waiting {
		display: flex;
		align-items: center;
		gap: var(--space-8);
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.dot {
		width: var(--space-8);
		height: var(--space-8);
		flex: none;
		border-radius: 50%;
		background: var(--color-accent);
		animation: pulse 1.2s ease-in-out infinite alternate;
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

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-8) var(--space-16);
		margin-top: var(--space-24);
	}

	.primary,
	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
		transition:
			background-color var(--transition-fast),
			color var(--transition-fast);
	}

	.primary {
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.primary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.secondary {
		background: transparent;
		color: var(--color-accent-text);
	}

	.secondary:hover {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	/* Hauteur tactile garantie pour le lien d'annulation, sans casser le flux. */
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

	.state {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
	}

	@keyframes pulse {
		from {
			opacity: 0.35;
		}

		to {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.dot {
			animation: none;
		}
	}

	@media (min-width: 640px) {
		.panel {
			max-width: 28rem;
			padding: var(--space-48) var(--space-32);
		}

		.quickconnect-page {
			padding-right: max(var(--space-24), var(--safe-area-right));
			padding-left: max(var(--space-24), var(--safe-area-left));
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.quickconnect-page {
			padding: var(--space-64) var(--space-32);
		}
	}
</style>
