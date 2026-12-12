<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';

	import {
		ConnectionMode,
		defaultStorage,
		isLocalAddress,
		probeServer,
		readCredentials,
		sameOriginAddress,
		saveServer,
		type ServerProbe,
		type StorageLike,
		type StoredServer
	} from '#lib/connection/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import {
		connectToAddress,
		findDuplicateServer,
		isValidServerAddress,
		type AddServerFailure
	} from './connect.js';

	type Failure = AddServerFailure | { readonly ok: false; readonly kind: 'duplicate' };

	let {
		storage = defaultStorage(),
		navigate = defaultNavigate,
		probe = probeServer,
		now = Date.now,
		initialAddress = sameOriginAddress() ?? ''
	}: {
		storage?: StorageLike | null;
		navigate?: (hash: string) => void;
		probe?: ServerProbe;
		now?: () => number;
		/** Hôte proposé à l'ouverture ; par défaut le serveur qui sert le document. */
		initialAddress?: string;
	} = $props();

	const i18n = getI18nStore();

	// Première visite : le document est servi par un serveur (montage `/web`), son
	// origine est donc le serveur à ajouter. Le champ reste modifiable.
	let address = $state(untrack(() => initialAddress));
	let submitting = $state(false);
	let failure = $state<Failure | null>(null);
	let addressInput = $state<HTMLInputElement | null>(null);
	let errorBox = $state<HTMLDivElement | null>(null);

	const addressIsLocal = $derived(
		isValidServerAddress(address) && isLocalAddress(address)
	);
	const networkHint = $derived(
		!isValidServerAddress(address)
			? null
			: addressIsLocal
				? i18n.t('App.SelectServerLocal')
				: i18n.t('App.SelectServerRemote')
	);

	const errorView = $derived.by(() => {
		if (!failure) return null;

		const title = i18n.t('HeaderConnectionFailure');
		switch (failure.kind) {
			case 'invalid-url':
				return { title, message: i18n.t('App.AddServerInvalidUrl') };
			case 'not-jellyfin':
				return { title, message: i18n.t('App.AddServerNotJellyfin') };
			case 'version-too-old':
				return {
					title,
					message: i18n.t('App.AddServerVersionTooOld', [failure.version ?? '?'])
				};
			case 'certificate':
				return { title, message: i18n.t('App.AddServerCertificate') };
			case 'id-mismatch':
				return { title, message: i18n.t('App.AddServerIdMismatch') };
			case 'duplicate':
				return { title, message: i18n.t('App.AddServerDuplicate') };
			default:
				return { title, message: i18n.t('App.AddServerUnreachable') };
		}
	});

	function defaultNavigate(hash: string): void {
		if (typeof window === 'undefined') return;
		window.location.hash = hash;
	}

	async function fail(next: Failure): Promise<void> {
		failure = next;
		await tick();
		errorBox?.focus();
	}

	async function onSubmit(event: Event): Promise<void> {
		event.preventDefault();
		if (submitting) return;

		failure = null;
		const value = address.trim();
		if (!isValidServerAddress(value)) {
			await fail({ ok: false, kind: 'invalid-url', url: value });
			return;
		}

		submitting = true;

		try {
			const outcome = await connectToAddress(value, probe);
			if (!outcome.ok) {
				await fail(outcome);
				return;
			}

			const credentials = readCredentials(storage);
			if (findDuplicateServer(credentials.Servers, outcome.info, outcome.url)) {
				await fail({ ok: false, kind: 'duplicate' });
				return;
			}

			const mode = outcome.isLocal ? ConnectionMode.Local : ConnectionMode.Manual;
			const record: StoredServer = {
				Id: outcome.info.Id,
				Name: outcome.info.ServerName || outcome.info.Id,
				ManualAddress: outcome.url,
				LastConnectionMode: mode
			};
			if (outcome.isLocal) record.LocalAddress = outcome.url;
			else if (outcome.info.LocalAddress) record.LocalAddress = outcome.info.LocalAddress;

			saveServer(record, storage, now());
			navigate(`#/login?serverid=${encodeURIComponent(outcome.info.Id)}`);
		} catch {
			await fail({ ok: false, kind: 'unreachable', url: value });
		} finally {
			submitting = false;
		}
	}

	onMount(() => {
		addressInput?.focus();
	});
</script>

<div class="add-server-page" data-testid="add-server-page">
	<section class="panel" aria-labelledby="add-server-title">
		<h1 id="add-server-title">{i18n.t('HeaderConnectToServer')}</h1>

		{#if errorView}
			<div id="add-server-error" class="alert" role="alert" tabindex="-1" bind:this={errorBox}>
				<strong>{errorView.title}</strong>
				<p>{errorView.message}</p>
			</div>
		{/if}

		<form
			class="add-server-form"
			aria-labelledby="add-server-title"
			aria-busy={submitting}
			onsubmit={(event) => void onSubmit(event)}
		>
			<div class="field">
				<label for="add-server-address">{i18n.t('LabelServerHost')}</label>
				<input
					id="add-server-address"
					bind:this={addressInput}
					bind:value={address}
					type="text"
					name="serverAddress"
					inputmode="url"
					autocomplete="url"
					autocapitalize="off"
					spellcheck="false"
					aria-invalid={errorView ? 'true' : undefined}
					aria-describedby={errorView ? 'add-server-help add-server-error' : 'add-server-help'}
					disabled={submitting}
				/>
				<p id="add-server-help" class="help">{i18n.t('LabelServerHostHelp')}</p>
				{#if networkHint}
					<p class="network-hint" data-testid="network-hint">{networkHint}</p>
				{/if}
			</div>

			<button type="submit" class="submit" disabled={submitting} aria-busy={submitting}>
				{submitting ? i18n.t('App.AddServerConnecting') : i18n.t('Connect')}
			</button>
			<button
				type="button"
				class="cancel"
				disabled={submitting}
				onclick={() => navigate('#/selectserver')}
			>
				{i18n.t('ButtonCancel')}
			</button>

			{#if submitting}
				<p class="visually-hidden" role="status">{i18n.t('App.AddServerConnecting')}</p>
			{/if}
		</form>
	</section>
</div>

<style>
	.add-server-page {
		display: flex;
		align-items: flex-start;
		justify-content: center;
		width: 100%;
		min-height: calc(100vh - var(--header-height));
		padding: var(--space-32) var(--space-16);
		box-sizing: border-box;
	}

	.panel {
		width: 100%;
		max-width: 32rem;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	h1 {
		margin: 0 0 var(--space-24);
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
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

	.add-server-form {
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

	.help {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.network-hint {
		margin: 0;
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-medium);
	}

	.submit,
	.cancel {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.submit {
		border: 1px solid var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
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

	.cancel {
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		transition:
			border-color var(--transition-fast),
			background-color var(--transition-fast);
	}

	.cancel:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 640px) {
		.add-server-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		.panel {
			padding: var(--space-32);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.add-server-page {
			padding: var(--space-48) var(--space-32);
		}
	}
</style>
