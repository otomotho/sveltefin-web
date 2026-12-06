<script lang="ts">
	/** Confirmation modale minimale (suppression de playlist, actions DVR Live TV). */
	import { tick } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		title,
		message,
		confirmLabel,
		/** Libellé du bouton d'annulation ; « Annuler » par défaut (Live TV : « Garder l'enregistrement »). */
		cancelLabel = undefined,
		busy = false,
		onClose,
		onConfirm
	}: {
		open: boolean;
		title: string;
		message: string;
		confirmLabel: string;
		cancelLabel?: string;
		busy?: boolean;
		onClose: () => void;
		onConfirm: () => void;
	} = $props();

	const i18n = getI18nStore();
	let panel = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (!open) return;

		void tick().then(() => {
			if (!open) return;
			const focusable = getFocusableElements(panel);
			(focusable.at(-1) ?? panel)?.focus();
		});
	});

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (!busy) onClose();
			return;
		}

		trapTabKey(panel, event);
	}
</script>

{#if open}
	<div class="dialog-layer" data-overlay>
		<button
			class="scrim"
			type="button"
			tabindex="-1"
			aria-label={i18n.t('ButtonClose')}
			onclick={() => {
				if (!busy) onClose();
			}}
		></button>

		<div
			bind:this={panel}
			class="dialog"
			role="alertdialog"
			aria-modal="true"
			aria-labelledby="confirm-title"
			aria-describedby="confirm-message"
			tabindex="-1"
			onkeydown={handleKeydown}
		>
			<h2 id="confirm-title">{title}</h2>
			<p id="confirm-message">{message}</p>
			<div class="actions">
				<button
					class="button"
					type="button"
					disabled={busy}
					onclick={() => {
						if (!busy) onClose();
					}}
				>
					{cancelLabel ?? i18n.t('ButtonCancel')}
				</button>
				<button
					class="button danger"
					type="button"
					disabled={busy}
					data-testid="confirm-delete"
					onclick={onConfirm}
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
		z-index: 41;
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
	}

	.dialog {
		position: relative;
		width: min(420px, 100%);
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-card);
	}

	h2 {
		margin: 0 0 var(--space-12);
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	p {
		margin: 0 0 var(--space-24);
		color: var(--color-text);
		font-size: var(--font-size-14);
		line-height: var(--line-height-body);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-8);
	}

	.button {
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-sans);
		font-size: var(--font-size-14);
		cursor: pointer;
	}

	.button.danger {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
	}

	.button:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.button.danger:hover:not(:disabled) {
		background: var(--color-accent-soft);
		color: var(--color-text);
	}

	.button:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.button:disabled {
		cursor: progress;
		opacity: 0.6;
	}
</style>
