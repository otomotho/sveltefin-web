<script lang="ts">
	import { tick } from 'svelte';

	import type { ConnectionStore } from '#lib/session/connection.svelte.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import { getFocusableElements, trapTabKey } from './focus-trap.js';
	import { NAV_ITEMS, type NavItem } from './nav.js';
	import NavLinks from './NavLinks.svelte';
	import UserArea from './UserArea.svelte';

	let {
		open,
		onClose,
		activePath,
		activeParentId = null,
		navItems = NAV_ITEMS,
		connection
	}: {
		open: boolean;
		onClose: () => void;
		activePath: string;
		activeParentId?: string | null;
		navItems?: readonly NavItem[];
		connection: ConnectionStore;
	} = $props();

	let panel = $state<HTMLDivElement | null>(null);
	const i18n = getI18nStore();

	// À l'ouverture : verrouille le fond, déplace le focus dans le dialogue. Le nettoyage
	// restaure le défilement quand le drawer se ferme ou est démonté.
	$effect(() => {
		if (!open) return;

		const body = document.body;
		const previousOverflow = body.style.overflow;
		body.style.overflow = 'hidden';

		void tick().then(() => {
			const first = getFocusableElements(panel)[0];
			(first ?? panel)?.focus();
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
	<div class="drawer-layer">
		<button
			class="scrim"
			type="button"
			tabindex="-1"
			aria-label={i18n.t('MenuClose')}
			data-testid="drawer-scrim"
			onclick={onClose}
		></button>

		<div
			bind:this={panel}
			id="app-drawer"
			class="drawer"
			role="dialog"
			aria-modal="true"
			aria-labelledby="drawer-title"
			tabindex="-1"
			onkeydown={handleKeydown}
		>
			<div class="drawer-header">
				<h2 class="drawer-title" id="drawer-title">{i18n.t('App.MainMenu')}</h2>
				<button
					class="icon-button"
					type="button"
					aria-label={i18n.t('MenuClose')}
					onclick={onClose}
				>
					<svg
						viewBox="0 0 24 24"
						width="22"
						height="22"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						stroke-linecap="round"
						aria-hidden="true"
						focusable="false"
					>
						<path d="M6 6l12 12M18 6L6 18" />
					</svg>
				</button>
			</div>

			<NavLinks
				variant="drawer"
				{activePath}
				{activeParentId}
				items={navItems}
				onNavigate={onClose}
			/>

			<div class="drawer-footer">
				<!-- Zone informative : le menu utilisateur vit dans l'en-tête, et un
				     bouton de plus ici casserait le piège de focus du tiroir. -->
				<UserArea store={connection} menu={false} />
			</div>
		</div>
	</div>
{/if}

<style>
	.drawer-layer {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: flex;
	}

	.scrim {
		position: absolute;
		inset: 0;
		padding: 0;
		border: 0;
		background: var(--color-scrim);
		cursor: pointer;
		animation: scrim-in var(--transition-fast);
	}

	.drawer {
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 100%;
		height: 100%;
		padding-top: var(--safe-area-top);
		padding-bottom: var(--safe-area-bottom);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		animation: drawer-in var(--transition-fast);
	}

	.drawer-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-16);
		min-height: var(--header-height);
		padding-right: max(var(--space-16), var(--safe-area-right));
		padding-left: max(var(--space-24), var(--safe-area-left));
		border-bottom: 1px solid var(--color-border);
	}

	.drawer-title {
		margin: 0;
		font-size: var(--font-size-20);
		line-height: var(--line-height-tight);
	}

	.icon-button {
		display: grid;
		place-items: center;
		width: var(--control-min);
		height: var(--control-min);
		flex: none;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		cursor: pointer;
		transition:
			background-color var(--transition-fast),
			border-color var(--transition-fast);
	}

	.icon-button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.drawer-footer {
		margin-top: auto;
		padding: var(--space-16) max(var(--space-16), var(--safe-area-right)) var(--space-16)
			max(var(--space-16), var(--safe-area-left));
		border-top: 1px solid var(--color-border);
	}

	@keyframes drawer-in {
		from {
			transform: translateX(-100%);
		}

		to {
			transform: translateX(0);
		}
	}

	@keyframes scrim-in {
		from {
			opacity: 0;
		}

		to {
			opacity: 1;
		}
	}

	@media (min-width: 768px) {
		.drawer {
			width: var(--drawer-width);
			max-width: var(--drawer-width);
		}
	}
</style>
