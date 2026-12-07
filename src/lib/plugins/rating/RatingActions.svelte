<script lang="ts">
	/**
	 * Plugin interne « rating » (ADR-0016) : note par étoiles 1–10.
	 *
	 * Simkl note en entiers 1–10 : cinq étoiles, deux crans par étoile
	 * (gauche = 2k−1, droite = 2k), aucune conversion. Le serveur Jellyfin
	 * reçoit directement le cran choisi ; 0 représente « non noté ».
	 *
	 * Composant autonome : il ne dépend d'aucun store du cœur et ne s'affiche
	 * que sur un film ou une série (Simkl ne note pas les épisodes).
	 */
	import { untrack } from 'svelte';

	import type { BaseItemDto, JellyfinApiClient } from '../../api/index.js';
	import { getI18nStore } from '../../i18n/runtime.js';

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
	let ratingGroup = $state<HTMLElement | null>(null);

	/** Remplissage d'une étoile : 0, 50 ou 100 % selon la note courante. */
	function starFill(star: number): number {
		const value = rating ?? 0;
		if (value >= star * 2) return 100;
		return value === star * 2 - 1 ? 50 : 0;
	}

	function focusRatingStep(step: number): void {
		ratingGroup?.querySelector<HTMLInputElement>(`input[data-step="${step}"]`)?.focus();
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
		} catch {
			rating = previous;
			failed = true;
		} finally {
			pending = false;
		}
	}

	/** Choisir le cran déjà actif le retire (envoie 0), comme le bouton. */
	async function toggleRating(step: number): Promise<void> {
		if (!Number.isInteger(step) || step < 1 || step > 10) return;
		await setRating(rating === step ? null : step);
	}

	/**
	 * Les flèches sont gérées nativement par les radios ; on n'ajoute que
	 * Home/End (sélection, pas retrait) et Delete/Retour arrière (retrait).
	 */
	function onRatingKeydown(event: KeyboardEvent): void {
		if (pending) return;

		if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			void setRating(null);
			return;
		}

		if (event.key === 'Home' || event.key === 'End') {
			event.preventDefault();
			const step = event.key === 'Home' ? 1 : 10;
			focusRatingStep(step);
			if (rating !== step) void toggleRating(step);
		}
	}
</script>

{#if visible}
	<div
		class="rating-group"
		role="radiogroup"
		aria-label={i18n.t('App.UserRating')}
		aria-busy={pending}
		data-testid="details-rating"
		bind:this={ratingGroup}
	>
		<div class="rating-stars">
			{#each RATING_STARS as star (star)}
				<span class="star">
					<span class="star-fill" style:--fill={`${starFill(star)}%`} aria-hidden="true"></span>
					{#each [star * 2 - 1, star * 2] as step (step)}
						<input
							class="star-zone"
							class:end={step % 2 === 0}
							type="radio"
							name="details-rating"
							value={step}
							data-step={step}
							checked={rating === step}
							aria-label={i18n.t('App.UserRatingSet', [step])}
							aria-disabled={pending}
							onchange={() => {
								if (!pending) void toggleRating(step);
							}}
							onclick={() => {
								// Reclic sur le cran actif : retrait explicite.
								if (!pending && rating === step) void toggleRating(step);
							}}
							onkeydown={onRatingKeydown}
						/>
					{/each}
				</span>
			{/each}
		</div>
		<span class="rating-value" aria-live="polite">{rating ?? 0}/10</span>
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
	/*
	 * Cinq étoiles SVG, deux zones de 24 px chacune (10 crans). La rangée garde
	 * la hauteur minimale de 44 px ; le focus est visible sur la demi-étoile
	 * atteinte. Aucune cible ne dépend d'un survol.
	 */
	.rating-group {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		align-items: center;
		min-height: var(--control-min);
	}

	.rating-stars {
		display: inline-flex;
		align-items: center;
	}

	.star {
		--star-mask: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%3E%3Cpath%20fill='white'%20d='M12%202.5l2.95%205.98%206.6.96-4.78%204.66%201.13%206.57L12%2017.6l-5.9%203.1%201.13-6.57L2.45%209.44l6.6-.96z'/%3E%3C/svg%3E");
		position: relative;
		display: block;
		width: 48px;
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
		inset: 9px;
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

	.star-zone {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		width: 50%;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		appearance: none;
		background: transparent;
		cursor: pointer;
	}

	.star-zone.end {
		left: auto;
		right: 0;
	}

	.star-zone:hover:not([aria-disabled='true']) {
		/* Halo circulaire : la demi-étoile ne peint pas un rectangle plein. */
		background: radial-gradient(
			circle,
			color-mix(in srgb, var(--color-accent) 24%, transparent) 0 40%,
			transparent 72%
		);
	}

	.star-zone:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
		background: var(--color-accent-soft);
	}

	.star-zone[aria-disabled='true'] {
		cursor: progress;
	}

	.rating-value {
		min-width: 3.5ch;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
		font-variant-numeric: tabular-nums;
	}

	.rating-clear {
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.rating-clear:hover:not([aria-disabled='true']) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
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

		.rating-value {
			font-size: var(--font-size-16);
		}

		.rating-clear {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
