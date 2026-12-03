<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { LOG_PAGE_SIZE, splitLogLevel, splitLogLines } from './store.svelte.js';

	let {
		content,
		pageSize = LOG_PAGE_SIZE
	}: {
		content: string;
		pageSize?: number;
	} = $props();

	const i18n = getI18nStore();
	const lines = $derived(splitLogLines(content));
	// Initialisé par l'effet ci-dessous : la première tranche est rendue avant la peinture.
	let visible = $state(0);
	let sentinel = $state<HTMLDivElement | null>(null);

	// Nouveau fichier (ou rafraîchissement) : on repart de la première tranche.
	$effect(() => {
		void content;
		visible = pageSize;
	});

	const shown = $derived(lines.slice(0, visible));
	const remaining = $derived(Math.max(0, lines.length - visible));
	const nextBatch = $derived(Math.min(pageSize, remaining));

	function showMore(): void {
		if (remaining === 0) return;
		visible = Math.min(lines.length, visible + pageSize);
	}

	// Chargement à la demande quand la fin de la tranche entre dans la zone visible
	// du panneau : le DOM ne reçoit jamais les 10 Mo d'un coup.
	$effect(() => {
		const node = sentinel;
		if (!node || remaining === 0) return;
		if (typeof IntersectionObserver === 'undefined') return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) showMore();
			},
			{ rootMargin: '240px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	});
</script>

<section class="log-panel">
	<div class="log-scroll">
		<div class="log-text" data-testid="log-content">
			{#each shown as line, index (index)}
				{@const parts = splitLogLevel(line)}
				<span class="log-line" data-testid="log-line">
					{#if parts.level}
						{parts.prefix}<span class="log-level" data-level={parts.level}>[{parts.level}]</span>{parts.rest}
					{:else}
						{line}
					{/if}
				</span>
			{/each}
		</div>

		{#if remaining > 0}
			<div class="sentinel" bind:this={sentinel} aria-hidden="true"></div>
		{/if}
	</div>

	{#if remaining > 0}
		<div class="more">
			<p class="remaining">{i18n.t('App.AdminLogRemaining', [remaining])}</p>
			<button type="button" class="show-more" onclick={showMore}>
				{i18n.t('App.AdminLogShowMore', [nextBatch])}
			</button>
		</div>
	{/if}
</section>

<style>
	.log-panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.log-scroll {
		max-height: min(70vh, 720px);
		overflow: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.log-text {
		padding: var(--space-16);
		color: var(--color-text);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: var(--font-size-14);
		line-height: 1.45;
	}

	.log-line {
		display: block;
		min-height: 1.45em;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	/*
	 * Le niveau garde le texte normal (`--color-text`) ; seule la pastille porte
	 * `--color-accent-soft`. La paire text/on-accent-soft est vérifiée AA sur les
	 * dix thèmes (tests/unit/theme-contrast.test.ts) et sur le rendu réel en e2e.
	 */
	.log-level {
		padding: 0 var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
	}

	.sentinel {
		height: 1px;
	}

	.more {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-12);
	}

	.remaining {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.show-more {
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.show-more:hover {
		border-color: var(--color-accent);
	}

	.show-more:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}
</style>
