<script lang="ts">
	/**
	 * Plugin interne « rating » (ADR-0016) : note par étoiles 1–10.
	 *
	 * Simkl note en entiers 1–10 : cinq étoiles, deux crans par étoile
	 * (gauche = 2k−1, droite = 2k), aucune conversion. Le serveur Jellyfin
	 * reçoit directement le cran choisi ; 0 représente « non noté ».
	 *
	 * La rangée est un seul `role="slider"` : un nœud focusable pour les dix
	 * valeurs, pas dix radios. La position X choisit le demi-cran, les flèches
	 * font ±1, Home/End vont aux bornes, Delete/Retour arrière retirent.
	 */
	import { untrack } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '../../api/index.js';
	import { getI18nStore } from '../../i18n/runtime.js';
	import { emitRatingWritten } from '../events.js';

	let {
		item,
		client,
		userId
	}: {
		item: BaseItemDto;
		client: JellyfinApiClient | null;
		userId: string | null;
	} = $props();

	const i18n = getI18nStore();
	const RATING_STARS = [1, 2, 3, 4, 5] as const;
	const RATING_MIN = 1;
	const RATING_MAX = 10;

	/** 0, null et l'absence sont « non noté » : une seule représentation. */
	function normalizeRating(value: unknown): number | null {
		return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
	}

	const visible = $derived(
		(item.Type === 'Movie' || item.Type === 'Series') &&
			Boolean(item.Id) &&
			client !== null &&
			userId !== null
	);

	// La note initiale vient du DTO une fois au montage ; le plugin ne suit pas
	// les changements d'item (il est remonté pour chaque page détails).
	let rating = $state<number | null>(untrack(() => normalizeRating(item.UserData?.Rating)));
	let pending = $state(false);
	let failed = $state(false);
	let starsEl = $state<HTMLElement | null>(null);

	const valueText = $derived(
		rating === null
			? i18n.t('App.UserRatingEmpty')
			: i18n.t('App.UserRatingValue', [String(rating)])
	);
	/*
	 * Le bouton affiche « 8/10 » : son nom accessible doit **contenir** ce texte
	 * visible, sinon axe signale `label-content-name-mismatch` (corrigé le 2026-12-08).
	 */
	const valueLabel = $derived(
		`${rating ?? 0}/10 — ` +
			(rating === null ? i18n.t('App.UserRating') : i18n.t('App.UserRatingClearCurrent'))
	);

	/** Remplissage d'une étoile : 0, 50 ou 100 % selon la note courante. */
	function starFill(star: number): number {
		const value = rating ?? 0;
		if (value >= star * 2) return 100;
		return value === star * 2 - 1 ? 50 : 0;
	}

	/** Position X dans la rangée → demi-étoile : gauche 2k−1, droite 2k. */
	function stepFromClientX(clientX: number): number {
		const rect = starsEl?.getBoundingClientRect();
		if (!rect || rect.width <= 0) return RATING_MIN;

		const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
		return Math.min(RATING_MAX, Math.max(RATING_MIN, Math.floor(ratio * 10) + 1));
	}

	async function setRating(value: number | null): Promise<void> {
		const itemId = item.Id;
		if (!itemId || !client || !userId || pending) return;

		const previous = rating;
		rating = normalizeRating(value);
		failed = false;
		pending = true;

		try {
			const result = await client.setUserItemRating(itemId, userId, value);
			rating = normalizeRating(result.Rating);
			// Écriture Jellyfin réussie : les plugins abonnés (Simkl) peuvent suivre.
			const providerIds: Record<string, string> = {};
			for (const [key, value] of Object.entries(item.ProviderIds ?? {})) {
				if (typeof value === 'string') providerIds[key] = value;
			}
			emitRatingWritten({ itemId, type: item.Type, providerIds, rating });
		} catch {
			rating = previous;
			failed = true;
		} finally {
			pending = false;
		}
	}

	/** Cliquer/toucher le cran déjà actif le retire (envoie 0). */
	async function chooseStep(step: number): Promise<void> {
		const next = Math.min(RATING_MAX, Math.max(RATING_MIN, step));
		await setRating(rating === next ? null : next);
	}

	function onPointerDown(event: PointerEvent): void {
		if (pending) return;
		event.preventDefault();
		starsEl?.focus();
		void chooseStep(stepFromClientX(event.clientX));
	}

	function onKeydown(event: KeyboardEvent): void {
		if (pending) return;

		let next: number | null;
		if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
			next = Math.min(RATING_MAX, Math.max(RATING_MIN, (rating ?? 0) + 1));
		} else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
			next = Math.max(RATING_MIN, (rating ?? RATING_MIN + 1) - 1);
		} else if (event.key === 'Home') {
			next = RATING_MIN;
		} else if (event.key === 'End') {
			next = RATING_MAX;
		} else if (event.key === 'Delete' || event.key === 'Backspace') {
			next = null;
		} else {
			return;
		}

		event.preventDefault();
		void setRating(next);
	}
</script>

{#if visible}
	<div class="rating-group" aria-busy={pending} data-testid="details-rating">
		<div
			class="rating-slider"
			role="slider"
			tabindex="0"
			aria-label={i18n.t('App.UserRating')}
			aria-valuemin={RATING_MIN}
			aria-valuemax={RATING_MAX}
			aria-valuenow={rating ?? RATING_MIN}
			aria-valuetext={valueText}
			aria-disabled={pending}
			bind:this={starsEl}
			onpointerdown={onPointerDown}
			onkeydown={onKeydown}
		>
			<div class="rating-stars" aria-hidden="true">
				{#each RATING_STARS as star (star)}
					<span class="star">
						<span class="star-fill" style:--fill={`${starFill(star)}%`}></span>
					</span>
				{/each}
			</div>
		</div>
		<button
			class="rating-value"
			type="button"
			aria-label={valueLabel}
			aria-disabled={pending || rating === null}
			onclick={() => {
				// Cliquer la valeur active la retire.
				if (!pending && rating !== null) void setRating(null);
			}}
		>
			<span aria-live="polite">{rating ?? 0}/10</span>
		</button>
		<button
			class="rating-clear"
			type="button"
			aria-disabled={pending || rating === null}
			onclick={() => {
				if (!pending && rating !== null) void setRating(null);
			}}
		>
			{i18n.t('App.UserRatingClear')}
		</button>
		{#if failed}
			<span class="rating-error" role="alert">{i18n.t('App.UserActionError')}</span>
		{/if}
	</div>
{/if}

<style>
	.rating-group {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
		min-height: var(--control-min);
	}

	.rating-slider {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		border-radius: var(--radius-sm);
		cursor: pointer;
		touch-action: manipulation;
	}

	.rating-slider:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
		background: var(--color-accent-soft);
	}

	.rating-slider[aria-disabled='true'] {
		cursor: progress;
	}

	.rating-stars {
		display: inline-flex;
		align-items: center;
	}

	.star {
		--star-mask: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%3E%3Cpath%20fill='white'%20d='M12%202.5l2.95%205.98%206.6.96-4.78%204.66%201.13%206.57L12%2017.6l-5.9%203.1%201.13-6.57L2.45%209.44l6.6-.96z'/%3E%3C/svg%3E");
		position: relative;
		display: block;
		width: 40px;
		height: var(--control-min);
	}

	/*
	 * L'étoile est une forme masquée, pas un SVG par état : un pseudo-élément
	 * pour le fond, un span pour le remplissage. « white » est l'alpha du
	 * masque, pas une couleur de thème.
	 */
	.star::before,
	.star-fill {
		position: absolute;
		inset: 10px;
		background: var(--color-text-muted);
		-webkit-mask: var(--star-mask) center / contain no-repeat;
		mask: var(--star-mask) center / contain no-repeat;
	}

	.star::before {
		content: '';
	}

	.star-fill {
		background: var(--color-accent);
		clip-path: inset(0 calc(100% - var(--fill, 0%)) 0 0);
		pointer-events: none;
	}

	.rating-value {
		min-height: var(--control-min);
		padding: 0 var(--space-4);
		border: 0;
		background: none;
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}

	.rating-value:hover:not([aria-disabled='true']) {
		color: var(--color-text);
		text-decoration: underline;
	}

	.rating-value[aria-disabled='true'] {
		cursor: default;
	}

	.rating-clear {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-muted);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.rating-clear:hover:not([aria-disabled='true']) {
		border-color: var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
	}

	.rating-clear[aria-disabled='true'] {
		cursor: default;
		opacity: 0.6;
	}

	.rating-error {
		flex-basis: 100%;
		color: var(--color-accent-text);
		font-size: var(--font-size-14);
	}

	@media (min-width: 1920px) {
		.star {
			width: 64px;
			height: var(--control-tv);
		}

		.rating-slider,
		.rating-value,
		.rating-clear {
			min-height: var(--control-tv);
		}

		.rating-value,
		.rating-clear {
			font-size: var(--font-size-16);
		}
	}
</style>
