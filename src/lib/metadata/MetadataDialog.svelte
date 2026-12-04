<script lang="ts" module>
	// Compteur partagé : deux dialogues ouverts en même temps ne produisent jamais
	// deux fois le même `aria-labelledby`.
	let dialogCounter = 0;
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getFocusableElements, trapTabKey } from '#lib/layout/focus-trap.js';

	let {
		open,
		title,
		onClose,
		children
	}: {
		open: boolean;
		title: string;
		onClose: () => void;
		children: Snippet;
	} = $props();

	const i18n = getI18nStore();
	dialogCounter += 1;
	const titleId = `metadata-dialog-${dialogCounter}`;

	let panel = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (!open) return;

		const body = document.body;
		const previousOverflow = body.style.overflow;
		body.style.overflow = 'hidden';

		void tick().then(() => {
			(getFocusableElements(panel)[0] ?? panel)?.focus();
		});

		return () => {
			body.style.overflow = previousOverflow;
		};
	});

	function handleKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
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
			data-testid="metadata-dialog-scrim"
			onclick={onClose}
		></button>

		<div
			bind:this={panel}
			class="dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			tabindex="-1"
			onkeydown={handleKeydown}
		>
			<header class="dialog-header">
				<h2 id={titleId}>{title}</h2>
				<button class="close" type="button" aria-label={i18n.t('ButtonClose')} onclick={onClose}>
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
						<path
							d="M6 6l12 12M18 6L6 18"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</header>

			<div class="dialog-body">
				{@render children()}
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
		width: min(720px, 100%);
		max-height: calc(100vh - var(--space-32));
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.dialog-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		padding: var(--space-16) var(--space-24);
		border-bottom: 1px solid var(--color-border);
	}

	h2 {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.close {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		cursor: pointer;
	}

	.close:hover {
		border-color: var(--color-border);
		background: var(--color-surface-raised);
	}

	.close:focus-visible {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.dialog-body {
		overflow-y: auto;
		padding: var(--space-24);
	}
</style>
