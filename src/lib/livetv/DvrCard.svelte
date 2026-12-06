<script lang="ts">
	/*
	 * Carte commune aux trois onglets DVR : image, titre, lignes de contexte et
	 * actions. Le gabarit reproduit la carte `cardBuilder` de la référence
	 * (`showTitle`, `showParentTitle`, `preferThumb`) sans en reprendre le HTML.
	 */
	let {
		title,
		meta = [],
		badge = null,
		image = null,
		fallback = '·',
		href = null,
		hrefLabel = '',
		actionLabel = null,
		onAction = null,
		actionTestId = undefined,
		busy = false
	}: {
		title: string;
		meta?: readonly string[];
		badge?: string | null;
		image?: string | null;
		fallback?: string;
		/** Lien de lecture (enregistrement) ; `null` pour un minuteur. */
		href?: string | null;
		hrefLabel?: string;
		actionLabel?: string | null;
		onAction?: (() => void) | null;
		actionTestId?: string;
		busy?: boolean;
	} = $props();
</script>

<article class="dvr-card">
	<div class="card-image">
		{#if image}
			<img src={image} alt="" width="320" height="180" loading="lazy" decoding="async" />
		{:else}
			<span class="card-image-fallback" aria-hidden="true">{fallback}</span>
		{/if}
		{#if badge}
			<span class="dvr-badge">{badge}</span>
		{/if}
	</div>

	<div class="card-body">
		<h3 class="card-title">{title}</h3>
		{#each meta.filter((line) => line.trim().length > 0) as line, index (index)}
			<p class="card-meta">{line}</p>
		{/each}

		{#if href || (onAction && actionLabel)}
			<div class="card-actions">
				{#if href}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- destination fournie par l'appelant -->
					<a class="action primary" href={href}>{hrefLabel}</a>
				{/if}
				{#if onAction && actionLabel}
					<button
						type="button"
						class="action"
						data-testid={actionTestId}
						disabled={busy}
						onclick={() => onAction?.()}
					>
						{actionLabel}
					</button>
				{/if}
			</div>
		{/if}
	</div>
</article>

<style>
	.dvr-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		min-width: 0;
		height: 100%;
		padding-bottom: var(--space-4);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.card-image {
		position: relative;
		display: flex;
		aspect-ratio: 16 / 9;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
	}

	.card-image img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.card-image-fallback {
		color: var(--color-text-muted);
		font-size: var(--font-size-32);
		font-weight: var(--font-weight-bold);
	}

	.dvr-badge {
		position: absolute;
		top: var(--space-8);
		left: var(--space-8);
		padding: 0 var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-danger-soft, var(--color-accent-soft));
		color: var(--color-danger, var(--color-accent-text));
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		line-height: var(--control-min);
	}

	.card-body {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		padding: 0 var(--space-8);
	}

	.card-title {
		overflow: hidden;
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		line-height: var(--line-height-tight);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-meta {
		overflow: hidden;
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: var(--space-8);
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
		font: inherit;
		font-weight: var(--font-weight-bold);
		text-decoration: none;
		cursor: pointer;
	}

	.action.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
	}

	.action:hover {
		border-color: var(--color-accent);
	}

	.action:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	@media (min-width: 1920px) {
		.card-title {
			font-size: var(--font-size-20);
		}

		.card-meta {
			font-size: var(--font-size-16);
		}

		.action {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
