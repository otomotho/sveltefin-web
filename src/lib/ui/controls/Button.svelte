<script lang="ts">
	/*
	 * Bouton de base (issue 263) — source : HIG `buttons.md`.
	 *
	 * Invariants portés par le composant, pas par l'écran qui l'utilise :
	 *   - cible de 44×44 px minimum (44 pt, identique en CSS) ;
	 *   - état pressé visible (`:active`), obligatoire même pour un bouton custom ;
	 *   - le STYLE distingue l'action préférée, jamais la taille ;
	 *   - `danger` n'est jamais `primary` : une action destructive ne doit pas
	 *     être la plus attirante de l'écran.
	 *
	 * Le focus n'est pas géré ici : `:focus-visible` est global dans app.css,
	 * avec l'anneau adapté au thème et à la TV.
	 *
	 * `iconOnly` exige `label` : un bouton sans texte doit porter son nom
	 * accessible, sinon il n'est rien pour un lecteur d'écran.
	 */
	import type { Snippet } from 'svelte';

	import Icon from './Icon.svelte';
	import type { IconName } from './icons.js';

	type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

	let {
		variant = 'secondary',
		icon,
		iconOnly = false,
		label,
		loading = false,
		disabled = false,
		type = 'button',
		children,
		...rest
	}: {
		variant?: Variant;
		icon?: IconName;
		iconOnly?: boolean;
		label?: string;
		loading?: boolean;
		disabled?: boolean;
		type?: 'button' | 'submit' | 'reset';
		children?: Snippet;
	} & Record<string, unknown> = $props();

	const accessibleName = $derived(iconOnly ? label : undefined);
</script>

<button
	{...rest}
	class="btn"
	class:btn--primary={variant === 'primary'}
	class:btn--ghost={variant === 'ghost'}
	class:btn--danger={variant === 'danger'}
	class:btn--icon={iconOnly}
	{type}
	disabled={disabled || loading}
	aria-busy={loading ? 'true' : undefined}
	aria-label={accessibleName}
>
	{#if loading}
		<span class="btn__spinner" aria-hidden="true"></span>
	{:else if icon}
		<Icon name={icon} />
	{/if}
	{#if !iconOnly && children}
		<span class="btn__label">{@render children()}</span>
	{/if}
</button>

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
		min-block-size: var(--control-min);
		min-inline-size: var(--control-min);
		padding-inline: var(--space-16);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		line-height: 1;
		cursor: pointer;
		transition:
			background var(--transition-fast),
			border-color var(--transition-fast),
			transform var(--transition-fast);
	}

	.btn:hover:not(:disabled) {
		background: var(--color-surface-raised);
	}

	/* État pressé : le clic doit être senti, pas seulement déduit. */
	.btn:active:not(:disabled) {
		transform: scale(0.98);
	}

	.btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
		transform: none;
	}

	.btn--primary {
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
	}

	.btn--primary:hover:not(:disabled) {
		background: color-mix(in srgb, var(--color-accent) 88%, var(--color-text));
	}

	.btn--ghost {
		background: transparent;
		color: var(--color-text-muted);
	}

	.btn--ghost:hover:not(:disabled) {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.btn--danger {
		background: transparent;
		border-color: color-mix(in srgb, var(--color-danger) 55%, transparent);
		color: var(--color-danger);
	}

	.btn--danger:hover:not(:disabled) {
		background: var(--color-danger-soft);
	}

	.btn--icon {
		padding-inline: 0;
		inline-size: var(--control-min);
	}

	.btn__label {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.btn__spinner {
		inline-size: 14px;
		block-size: 14px;
		border: 2px solid currentColor;
		border-block-start-color: transparent;
		border-radius: 50%;
		animation: btn-spin 700ms linear infinite;
	}

	@keyframes btn-spin {
		to {
			transform: rotate(360deg);
		}
	}

	/*
	 * Mouvement réduit : on ne supprime pas le retour d'état (sinon le bouton
	 * paraît figé en chargement), on remplace la rotation par un pouls. Le bloc
	 * global de app.css force `animation-duration: .01ms !important` sur tout,
	 * d'où le `!important` ici : le feedback est une information, pas un décor.
	 */
	@media (prefers-reduced-motion: reduce) {
		.btn__spinner {
			animation: btn-pulse 1.2s ease-in-out infinite !important;
		}
	}

	@keyframes btn-pulse {
		50% {
			opacity: 0.35;
		}
	}
</style>
