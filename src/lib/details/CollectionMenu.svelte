<script lang="ts">
	import type { BaseItemDto } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';

	let {
		collections,
		addedIds,
		pending,
		onAdd
	}: {
		collections: readonly BaseItemDto[];
		addedIds: readonly string[];
		pending: boolean;
		onAdd: (collectionId: string) => void;
	} = $props();

	const i18n = getI18nStore();
	let open = $state(false);

	function add(collectionId: string | undefined): void {
		if (!collectionId) return;
		onAdd(collectionId);
	}
</script>

{#if collections.length > 0}
	<div class="collection-menu" class:open>
		<button
			class="menu-trigger"
			type="button"
			aria-expanded={open}
			aria-controls="details-collection-menu"
			onclick={() => (open = !open)}
		>
			{i18n.t('AddToCollection')}
		</button>

		{#if open}
			<ul
				id="details-collection-menu"
				class="menu"
				role="menu"
				aria-label={i18n.t('HeaderAddToCollection')}
			>
				{#each collections as collection (collection.Id)}
					<li role="none">
						<button
							class="menu-item"
							type="button"
							role="menuitemcheckbox"
							aria-checked={addedIds.includes(collection.Id ?? '')}
							disabled={pending}
							onclick={() => add(collection.Id)}
						>
							<span class="menu-name">{collection.Name}</span>
							{#if addedIds.includes(collection.Id ?? '')}
								<span class="menu-check" aria-hidden="true">✓</span>
								<span class="visually-hidden">{i18n.t('MessageItemsAdded')}</span>
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.collection-menu {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-8);
		max-width: 100%;
	}

	.collection-menu.open {
		width: min(320px, 100%);
	}

	.menu-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--control-min);
		padding: 0 var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		cursor: pointer;
	}

	.menu-trigger:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.menu-trigger:focus-visible,
	.menu-item:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	/*
	 * Panneau dans le flux : il pousse le synopsis au lieu de le recouvrir.
	 * Un popover absolu finissait toujours par trancher une ligne de texte.
	 */
	.menu {
		display: flex;
		flex-direction: column;
		width: min(320px, 100%);
		max-width: min(320px, 80vw);
		max-height: 320px;
		margin: 0;
		padding: var(--space-4);
		overflow-y: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		box-shadow: var(--shadow-card);
		list-style: none;
	}

	.menu-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-12);
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		text-align: left;
		cursor: pointer;
	}

	.menu-item:hover:not(:disabled) {
		background: var(--color-surface);
	}

	.menu-item:disabled {
		cursor: progress;
		opacity: 0.6;
	}

	.menu-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.menu-check {
		color: var(--color-accent-text);
		font-weight: var(--font-weight-bold);
	}

	@media (min-width: 1920px) {
		.menu-trigger,
		.menu-item {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
