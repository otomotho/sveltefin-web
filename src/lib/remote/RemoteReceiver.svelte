<script lang="ts">
	import { onMount } from 'svelte';

	import { getI18nStore } from '#lib/i18n/runtime.js';
	import { getSessionStore } from '#lib/session/session.svelte.js';

	import { getRemoteReceiver, type RemoteDisplayMessage } from './receiver.js';

	/**
	 * Côté cible de la télécommande (issue 216) : écoute les messages
	 * `GeneralCommand` / `Playstate` de **cette** session sur le WebSocket du
	 * client de session, les applique au lecteur local actif et affiche les
	 * messages reçus.
	 *
	 * Monté une seule fois par le layout, à l'intérieur de la garde de connexion :
	 * le canal est libéré au démontage (déconnexion, destruction du layout) et
	 * aucun comportement n'apparaît tant qu'aucun message n'arrive.
	 */
	const i18n = getI18nStore();
	const session = getSessionStore();
	const receiver = getRemoteReceiver();

	let message = $state<RemoteDisplayMessage | null>(null);
	let timer: ReturnType<typeof setTimeout> | null = null;

	function clearTimer(): void {
		if (timer === null) return;
		clearTimeout(timer);
		timer = null;
	}

	function showMessage(next: RemoteDisplayMessage): void {
		clearTimer();
		message = next;
		timer = setTimeout(() => {
			message = null;
			timer = null;
		}, next.timeoutMs ?? 8_000);
	}

	function dismiss(): void {
		clearTimer();
		message = null;
	}

	onMount(() => {
		const client = session.client;
		if (!client) return;

		const identity = { deviceId: session.deviceId, sessionId: null };
		const stop = client.subscribeSessionCommands({
			onPlaystate: (request) => {
				receiver.applyPlaystate(request, identity);
			},
			onGeneralCommand: (command) => {
				receiver.applyGeneralCommand(command, identity, showMessage);
			}
		});

		return () => {
			stop();
			clearTimer();
		};
	});
</script>

{#if message}
	<div class="remote-message" role="alert" data-testid="remote-message">
		{#if message.header}
			<p class="remote-message-header" data-testid="remote-message-header">{message.header}</p>
		{/if}
		<p class="remote-message-text" data-testid="remote-message-text">{message.text}</p>
		<button type="button" class="remote-message-close" onclick={dismiss}>
			{i18n.t('ButtonOk')}
		</button>
	</div>
{/if}

<style>
	.remote-message {
		position: fixed;
		right: var(--space-16);
		bottom: var(--space-16);
		left: var(--space-16);
		z-index: 1200;
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
		max-width: 32rem;
		margin: 0 auto;
		padding: var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-surface-raised);
		color: var(--color-text);
	}

	.remote-message-header {
		margin: 0;
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
	}

	.remote-message-text {
		margin: 0;
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
		white-space: pre-wrap;
	}

	.remote-message-close {
		align-self: flex-start;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font: inherit;
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}

	.remote-message-close:focus-visible {
		outline: 3px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
