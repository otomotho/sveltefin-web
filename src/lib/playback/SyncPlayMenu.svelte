<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { SyncPlayMachine, SyncPlaySnapshot } from './syncplay.js';

	let {
		machine = null,
		open = false,
		onClose = undefined
	}: {
		machine?: SyncPlayMachine | null;
		open?: boolean;
		onClose?: () => void;
	} = $props();

	const i18n = getI18nStore();

	let snapshot = $state<SyncPlaySnapshot | null>(null);
	let groupName = $state('');
	let busy = $state(false);

	$effect(() => {
		const current = machine;
		if (!current) {
			snapshot = null;
			return;
		}

		snapshot = current.snapshot();
		return current.onChange(() => {
			snapshot = current.snapshot();
		});
	});

	$effect(() => {
		if (open && machine && snapshot?.state === 'outOfGroup') {
			void machine.listGroups();
		}
	});

	async function createGroup(): Promise<void> {
		const name = groupName.trim();
		if (!machine || !name || busy) return;

		busy = true;
		try {
			await machine.createGroup(name);
			groupName = '';
		} finally {
			busy = false;
		}
	}

	async function joinGroup(groupId: string): Promise<void> {
		if (!machine || busy) return;

		busy = true;
		try {
			await machine.joinGroup(groupId);
		} finally {
			busy = false;
		}
	}

	async function leaveGroup(): Promise<void> {
		if (!machine || busy) return;

		busy = true;
		try {
			await machine.leaveGroup();
		} finally {
			busy = false;
		}
	}
</script>

{#if open}
	<div
		class="syncplay-panel"
		role="dialog"
		aria-label={i18n.t('App.SyncPlayOpen')}
		data-testid="syncplay-panel"
	>
		<header class="panel-header">
			<h2 class="panel-title">{i18n.t('App.SyncPlayOpen')}</h2>
			<button
				type="button"
				class="close-button"
				aria-label={i18n.t('App.SyncPlayClose')}
				data-testid="syncplay-close"
				onclick={() => onClose?.()}
			>
				{i18n.t('App.Close')}
			</button>
		</header>

		{#if !machine}
			<p class="empty" role="alert">{i18n.t('App.SyncPlayError')}</p>
		{:else if snapshot?.group}
			<div class="group" data-testid="syncplay-group">
				<p class="group-name" data-testid="syncplay-group-name">{snapshot.group.groupName}</p>
				<p
					class="badge"
					class:ready={snapshot.ready}
					data-testid="syncplay-ready"
					data-ready={snapshot.ready}
				>
					{snapshot.ready
						? i18n.t('App.SyncPlayReady')
						: i18n.t('App.SyncPlayConnecting')}
				</p>

				<h3 class="section-title">{i18n.t('App.SyncPlayMembers')}</h3>
				<ul class="members" data-testid="syncplay-members">
					{#each snapshot.participants as participant (participant)}
						<li>{participant}</li>
					{/each}
				</ul>

				<button
					type="button"
					class="danger-button"
					data-testid="syncplay-leave"
					disabled={busy}
					onclick={() => void leaveGroup()}
				>
					{i18n.t('App.SyncPlayLeave')}
				</button>
			</div>
		{:else}
			<div class="section-header">
				<h3 class="section-title">{i18n.t('App.SyncPlayGroups')}</h3>
				<button
					type="button"
					class="link-button"
					data-testid="syncplay-refresh"
					disabled={busy}
					onclick={() => void machine?.listGroups()}
				>
					{i18n.t('App.SyncPlayRefresh')}
				</button>
			</div>
			{#if !snapshot || snapshot.groups.length === 0}
				<p class="empty" data-testid="syncplay-empty">{i18n.t('App.SyncPlayNoGroups')}</p>
			{:else}
				<ul class="groups" data-testid="syncplay-groups">
					{#each snapshot.groups as group (group.groupId)}
						<li class="group-row">
							<button
								type="button"
								class="group-button"
								data-testid="syncplay-group-join"
								disabled={busy}
								onclick={() => void joinGroup(group.groupId)}
							>
								<span class="group-row-name">{group.groupName}</span>
								<span class="group-row-members">
									{group.participants.join(', ') || i18n.t('App.SyncPlayMembers')}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			<form
				class="create-form"
				onsubmit={(event) => {
					event.preventDefault();
					void createGroup();
				}}
			>
				<label class="field-label" for="syncplay-group-name">
					{i18n.t('App.SyncPlayGroupName')}
				</label>
				<input
					id="syncplay-group-name"
					class="field-input"
					data-testid="syncplay-create-name"
					bind:value={groupName}
					autocomplete="off"
				/>
				<button
					type="submit"
					class="primary-button"
					data-testid="syncplay-create"
					disabled={busy || groupName.trim().length === 0}
				>
					{i18n.t('App.SyncPlayCreate')}
				</button>
			</form>
		{/if}
	</div>
{/if}

<style>
	.syncplay-panel {
		position: absolute;
		top: calc(var(--space-16) + var(--safe-area-top) + var(--control-min) + var(--space-8));
		right: var(--space-16);
		z-index: 20;
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		width: min(20rem, calc(100vw - var(--space-32)));
		max-height: calc(100% - var(--space-32));
		overflow-y: auto;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface-raised);
		color: var(--color-text);
		box-shadow: var(--shadow-card);
	}

	.panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
	}

	.panel-title {
		margin: 0;
		font-size: var(--font-size-18);
	}

	.close-button,
	.primary-button,
	.danger-button,
	.group-button {
		min-height: var(--control-min);
		padding: var(--space-8) var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
		cursor: pointer;
	}

	.close-button {
		border-color: transparent;
		background: transparent;
	}

	.primary-button {
		background: var(--color-accent);
		color: var(--color-on-accent);
		border-color: transparent;
	}

	.danger-button {
		color: var(--color-text);
	}

	.close-button:focus-visible,
	.primary-button:focus-visible,
	.danger-button:focus-visible,
	.group-button:focus-visible,
	.field-input:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	.group {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
	}

	.group-name {
		margin: 0;
		font-size: var(--font-size-18);
		font-weight: 600;
	}

	.badge {
		align-self: flex-start;
		margin: 0;
		padding: var(--space-4) var(--space-8);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.badge.ready {
		color: var(--color-accent-text);
	}

	.section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-8);
	}

	.section-title {
		margin: 0;
		font-size: var(--font-size-14);
		color: var(--color-text-muted);
	}

	.link-button {
		min-height: var(--control-min);
		padding: var(--space-4) var(--space-8);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-accent-text);
		font: inherit;
		font-size: var(--font-size-12);
		cursor: pointer;
	}

	.link-button:focus-visible {
		outline: 3px solid var(--color-accent);
		outline-offset: 2px;
	}

	.members,
	.groups {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.members li {
		padding: var(--space-4) 0;
	}

	.group-row {
		display: flex;
	}

	.group-button {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		text-align: start;
	}

	.group-row-name {
		font-weight: 600;
	}

	.group-row-members,
	.empty {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.create-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		padding-top: var(--space-8);
		border-top: 1px solid var(--color-border);
	}

	.field-label {
		font-size: var(--font-size-12);
		color: var(--color-text-muted);
	}

	.field-input {
		min-height: var(--control-min);
		padding: var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
	}

	button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
