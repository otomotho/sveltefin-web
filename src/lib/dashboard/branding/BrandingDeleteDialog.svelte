<script lang="ts">
	// Confirmation de suppression d'une image de marque.
	//
	// Même mécanique que `ConfirmDialog` des plugins (focus sur « Annuler » pour
	// qu'une validation accidentelle ne supprime rien) mais sans les identifiants
	// propres aux plugins : la page de branding est livrée séparément.
	import { tick } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		title,
		message,
		confirmLabel,
		busy = false,
		onConfirm,
		onCancel
	}: {
		open: boolean;
		title: string;
		message: string;
		confirmLabel: string;
		busy?: boolean;
		onConfirm: () => void | Promise<void>;
		onCancel: () => void;
	} = $props();

	const i18n = getI18nStore();
	let panel = $state<HTMLDivElement | null>(null);
	let cancelButton = $state<HTMLButtonElement | null>(null);

	$effect(() => {
		if (!open) return;

		const body = document.body;
		const previousOverflow = body.style.overflow;
		body.style.overflow = 'hidden';

		void tick().then(() => {
			(cancelButton ?? getFocusableElements(panel)[0] ?? panel)?.focus();
		});

		return () => {
			body.style.overflow = previousOverflow;
		};
	});

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			onCancel();
			return;
		}

		trapTabKey(panel, event);
	}
</script>

{#if open}
	<div class="dialog-layer">
		<button
			class="scrim"
			type="button"
			tabindex="-1"
			aria-label={i18n.t('ButtonClose')}
			data-testid="branding-delete-scrim"
			onclick={onCancel}
		></button>

		<div
			bind:this={panel}
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="branding-delete-title"
			tabindex="-1"
			onkeydown={handleKeydown}
		>
			<h2 id="branding-delete-title">{title}</h2>
			<p class="message">{message}</p>

			<div class="actions">
				<button bind:this={cancelButton} class="secondary" type="button" onclick={onCancel}>
					{i18n.t('ButtonCancel')}
				</button>
				<button
					class="primary danger"
					type="button"
					disabled={busy}
					data-testid="branding-delete-confirm"
					onclick={() => void onConfirm()}
				>
					{confirmLabel}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.dialog-layer {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		place-items: center;
		padding: var(--space-16);
	}

	.scrim {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
		cursor: pointer;
	}

	.dialog {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		width: min(480px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow-y: auto;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog:focus {
		outline: none;
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.message {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		justify-content: flex-end;
		margin-top: var(--space-8);
	}

	button {
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font: inherit;
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.secondary {
		background: var(--color-surface);
		color: var(--color-text);
	}

	.primary.danger {
		border-color: var(--color-danger);
		background: var(--color-danger);
		color: var(--color-on-accent);
	}

	button:hover:not(:disabled) {
		border-color: var(--color-accent);
	}

	.primary.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	@media (min-width: 1920px) {
		button {
			min-height: var(--control-tv);
			font-size: var(--font-size-20);
		}
	}
</style>
