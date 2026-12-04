<script lang="ts" module>
	// Compteur partagé : plusieurs dialogues de la page ne produisent jamais deux
	// fois le même `aria-labelledby`.
	let backupDialogCounter = 0;
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		title,
		busy = false,
		dismissible = true,
		onClose,
		children,
		actions = undefined
	}: {
		open: boolean;
		title: string;
		busy?: boolean;
		/** Un dialogue de progression ne se ferme pas : il attend le serveur. */
		dismissible?: boolean;
		onClose: () => void;
		children: Snippet;
		actions?: Snippet | undefined;
	} = $props();

	const i18n = getI18nStore();
	let panel = $state<HTMLDivElement | null>(null);

	backupDialogCounter += 1;
	const titleId = `backups-dialog-title-${backupDialogCounter}`;

	$effect(() => {
		if (!open) return;

		const body = document.body;
		const previousOverflow = body.style.overflow;
		body.style.overflow = 'hidden';

		// Échap ne ferme rien pendant une opération serveur en cours.
		void tick().then(() => {
			if (!open) return;
			(getFocusableElements(panel)[0] ?? panel)?.focus();
		});

		return () => {
			body.style.overflow = previousOverflow;
		};
	});

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			if (dismissible && !busy) onClose();
			return;
		}

		trapTabKey(panel, event);
	}
</script>

{#if open}
	<div class="dialog-layer">
		{#if dismissible}
			<button
				class="scrim"
				type="button"
				tabindex="-1"
				aria-label={i18n.t('ButtonClose')}
				data-testid="backups-dialog-scrim"
				onclick={() => {
					if (!busy) onClose();
				}}
			></button>
		{:else}
			<!-- Voile non cliquable : un dialogue de progression reste modal. -->
			<div class="scrim" aria-hidden="true"></div>
		{/if}

		<div
			bind:this={panel}
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			tabindex="-1"
			onkeydown={handleKeydown}
		>
			<h2 id={titleId}>{title}</h2>
			{@render children()}
			{#if actions}
				<div class="actions">{@render actions()}</div>
			{/if}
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
		gap: var(--space-16);
		width: min(480px, 100%);
		max-height: calc(100vh - var(--space-32));
		overflow-y: auto;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-12);
		justify-content: flex-end;
		margin-top: var(--space-8);
	}
</style>
