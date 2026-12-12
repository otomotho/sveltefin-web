<script lang="ts">
	import { onMount } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { retryDelayMs, RETRY_BASE_MS } from './retry-backoff.js';

	let {
		onRetry,
		retryBaseMs = RETRY_BASE_MS
	}: {
		/** Relance la restauration de session (ou la sonde serveur). */
		onRetry?: () => void | Promise<void>;
		/** Délai de la première reprise automatique (tests) ; doublé ensuite. */
		retryBaseMs?: number;
	} = $props();

	const i18n = getI18nStore();
	// Marque invariante de l'application (même marqueur que l'écran de connexion).
	const BRAND_MARK = 'S';

	let attempt = $state(0);
	let busy = $state(false);
	let secondsLeft = $state(0);
	let disposed = false;
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	let countdown: ReturnType<typeof setInterval> | null = null;

	function clearTimers(): void {
		if (retryTimer !== null) clearTimeout(retryTimer);
		if (countdown !== null) clearInterval(countdown);
		retryTimer = null;
		countdown = null;
	}

	function schedule(): void {
		if (disposed || !onRetry) return;

		clearTimers();
		const delay = retryDelayMs(attempt, retryBaseMs);
		secondsLeft = Math.ceil(delay / 1000);
		countdown = setInterval(() => {
			secondsLeft = Math.max(0, secondsLeft - 1);
		}, 1000);
		retryTimer = setTimeout(() => {
			clearTimers();
			void retry();
		}, delay);
	}

	async function retry(): Promise<void> {
		if (busy || disposed || !onRetry) return;

		busy = true;
		try {
			await onRetry();
		} finally {
			busy = false;
			attempt += 1;
			// Si la reprise a réussi, l'écran est démonté : `disposed` empêche la relance.
			schedule();
		}
	}

	onMount(() => {
		schedule();

		return () => {
			disposed = true;
			clearTimers();
		};
	});
</script>

<section class="unavailable" aria-labelledby="connection-unavailable-title">
	<div class="brand">
		<span class="brand-mark" aria-hidden="true">{BRAND_MARK}</span>
	</div>

	<p class="eyebrow">{i18n.t('App.UnavailableEyebrow')}</p>
	<h1 id="connection-unavailable-title">{i18n.t('App.UnavailableTitle')}</h1>
	<p class="lede">{i18n.t('App.UnavailableHelp')}</p>

	<div class="actions">
		{#if onRetry}
			<button type="button" class="retry" disabled={busy} aria-busy={busy} onclick={retry}>
				{busy ? i18n.t('App.UnavailableRetrying') : i18n.t('App.Retry')}
			</button>
		{/if}
		<a class="choice" href="#/selectserver">{i18n.t('App.UnavailableChooseServer')}</a>
	</div>

	{#if onRetry && secondsLeft > 0}
		<p class="countdown" role="status">
			{i18n.t('App.UnavailableRetryIn', [String(secondsLeft)])}
		</p>
	{/if}
</section>

<style>
	.unavailable {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		width: 100%;
		max-width: var(--content-max);
		min-height: calc(100vh - var(--header-height));
		margin: 0 auto;
		padding: var(--space-64) var(--space-16) var(--space-48);
		box-sizing: border-box;
	}

	.brand {
		margin-bottom: var(--space-24);
	}

	.brand-mark {
		display: grid;
		place-items: center;
		width: var(--space-48);
		height: var(--space-48);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-24);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.eyebrow {
		margin: 0 0 var(--space-12);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.lede {
		max-width: 62ch;
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-20);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12) var(--space-16);
		margin-top: var(--space-32);
	}

	.retry,
	.choice {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border-radius: var(--radius-sm);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
		transition:
			border-color var(--transition-fast),
			background-color var(--transition-fast),
			color var(--transition-fast);
	}

	.retry {
		border: 1px solid var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-size: var(--font-size-16);
	}

	.retry:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.retry:disabled {
		border-color: var(--color-border);
		background: var(--color-surface-raised);
		color: var(--color-text-muted);
		cursor: progress;
	}

	.choice {
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		text-decoration: none;
	}

	.choice:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.countdown {
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	@media (min-width: 640px) {
		.unavailable {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.unavailable {
			padding: var(--space-64) var(--space-32) var(--space-48);
		}
	}

	@media (min-width: 1920px) {
		.retry,
		.choice {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
