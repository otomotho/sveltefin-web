<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { LiveSession } from '../model.js';

	let {
		session,
		busy = false,
		onSendMessage,
		onStop
	}: {
		session: LiveSession;
		busy?: boolean;
		onSendMessage: (text: string) => Promise<boolean>;
		onStop: () => void | Promise<unknown>;
	} = $props();

	const i18n = getI18nStore();

	let messageOpen = $state(false);
	let messageText = $state('');
	let sent = $state(false);

	const displayName = $derived(session.userName || i18n.t('LabelUser'));
	const deviceName = $derived(session.deviceName || i18n.t('LabelDevice'));
	const stateKey = $derived(
		session.state === 'playing'
			? 'App.DashboardPlaying'
			: session.state === 'paused'
				? 'App.DashboardPaused'
				: 'App.DashboardIdle'
	);
	const messageLabel = $derived(i18n.t('App.DashboardMessageTo', [displayName]));
	const messageId = $derived(`session-message-${session.id}`);

	function toggleMessage(): void {
		sent = false;
		messageOpen = !messageOpen;
		messageText = '';
	}

	async function submitMessage(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (messageText.trim().length === 0) return;

		const ok = await onSendMessage(messageText);
		if (!ok) return;

		messageOpen = false;
		messageText = '';
		sent = true;
	}

	async function stop(): Promise<void> {
		sent = false;
		await onStop();
	}
</script>

<article
	class="session"
	aria-label={i18n.t('App.DashboardSessionOf', [displayName, deviceName])}
	data-testid="dashboard-session"
>
	<div class="head">
		<span class="glyph" aria-hidden="true">
			{#if session.glyph === 'phone'}
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
					<rect x="7" y="2.5" width="10" height="19" rx="2" />
					<path d="M10.5 18.5h3" />
				</svg>
			{:else if session.glyph === 'tablet'}
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
					<rect x="4.5" y="3" width="15" height="18" rx="2" />
					<path d="M10.5 18h3" />
				</svg>
			{:else if session.glyph === 'tv'}
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
					<rect x="2.5" y="5" width="19" height="13" rx="2" />
					<path d="M8 21h8M12 18v3" />
				</svg>
			{:else}
				<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
					<rect x="2.5" y="4" width="19" height="12" rx="2" />
					<path d="M8 20h8M12 16v4" />
				</svg>
			{/if}
		</span>

		<div class="identity">
			<span class="device">{deviceName}</span>
			<span class="client">{session.clientLabel || '—'}</span>
		</div>

		<p class="state" data-state={session.state}>
			<span class="dot" aria-hidden="true"></span>
			{i18n.t(stateKey)}
		</p>
	</div>

	<div class="media">
		{#if session.mediaTitle}
			<p class="media-title">{session.mediaTitle}</p>
			{#if session.mediaSubtitle}
				<p class="media-subtitle">{session.mediaSubtitle}</p>
			{/if}
		{:else}
			<p class="media-subtitle">{i18n.t('App.DashboardNoPlayback')}</p>
		{/if}
	</div>

	{#if session.progressPercent !== null}
		<div class="progress">
			<progress
				max="100"
				value={session.progressPercent}
				aria-label={i18n.t('App.DashboardProgress', [session.mediaTitle])}
			></progress>
			<p class="time">
				{i18n.t('App.DashboardPosition', [session.positionLabel, session.durationLabel])}
			</p>
		</div>
	{/if}

	{#if session.canMessage || session.canStop}
		<div class="actions">
			{#if session.canMessage}
				<button
					type="button"
					class="action"
					aria-label={messageLabel}
					aria-expanded={messageOpen}
					disabled={busy}
					onclick={toggleMessage}
				>
					<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
						<path d="M4 5h16v11H9l-5 4z" />
					</svg>
					<span>{i18n.t('App.DashboardMessage')}</span>
				</button>
			{/if}

			{#if session.canStop}
				<button
					type="button"
					class="action danger"
					aria-label={i18n.t('App.DashboardStopFor', [displayName])}
					disabled={busy}
					onclick={() => void stop()}
				>
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
						<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" />
					</svg>
					<span>{i18n.t('App.DashboardStop')}</span>
				</button>
			{/if}
		</div>
	{/if}

	{#if messageOpen}
		<form class="message-form" aria-label={messageLabel} onsubmit={submitMessage}>
			<label for={messageId}>{i18n.t('LabelMessageText')}</label>
			<input
				id={messageId}
				name="message"
				type="text"
				value={messageText}
				disabled={busy}
				oninput={(event) => (messageText = event.currentTarget.value)}
			/>
			<div class="form-actions">
				<button
					type="submit"
					class="action primary"
					disabled={busy || messageText.trim().length === 0}
				>
					{i18n.t('ButtonSend')}
				</button>
				<button type="button" class="action" onclick={toggleMessage}>
					{i18n.t('ButtonCancel')}
				</button>
			</div>
		</form>
	{/if}

	{#if sent}
		<p class="sent" role="status">{i18n.t('App.DashboardMessageSent')}</p>
	{/if}

	<p class="user">{displayName}</p>
</article>

<style>
	.session {
		display: flex;
		flex-direction: column;
		gap: var(--space-12);
		height: 100%;
		padding: var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
		box-sizing: border-box;
	}

	.head {
		display: flex;
		align-items: flex-start;
		gap: var(--space-12);
		min-width: 0;
	}

	.glyph {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--space-32);
		height: var(--space-32);
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
	}

	.identity {
		display: grid;
		gap: var(--space-4);
		flex: 1;
		min-width: 0;
	}

	.device {
		font-size: var(--font-size-16);
		font-weight: var(--font-weight-bold);
		overflow-wrap: anywhere;
	}

	.client {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		overflow-wrap: anywhere;
	}

	.state {
		display: inline-flex;
		align-items: center;
		flex: none;
		gap: var(--space-4);
		margin: 0;
		padding: var(--space-4) var(--space-8);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		white-space: nowrap;
	}

	.dot {
		width: var(--space-8);
		height: var(--space-8);
		border-radius: 50%;
		background: var(--color-text-muted);
	}

	.state[data-state='playing'] .dot {
		background: var(--color-accent);
	}

	.media {
		display: grid;
		gap: var(--space-4);
		min-width: 0;
	}

	.media-title {
		margin: 0;
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-medium);
		overflow-wrap: anywhere;
	}

	.media-subtitle {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		overflow-wrap: anywhere;
	}

	.progress {
		display: grid;
		gap: var(--space-4);
	}

	progress {
		width: 100%;
		height: var(--space-4);
		accent-color: var(--color-accent);
	}

	.time {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-variant-numeric: tabular-nums;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin-top: auto;
	}

	.action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-8);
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

	.action:hover:not(:disabled) {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	.action.danger {
		color: var(--color-danger);
	}

	.action.danger:hover:not(:disabled) {
		border-color: var(--color-danger);
	}

	.action.primary {
		border-color: var(--color-accent);
		background: var(--color-accent);
		color: var(--color-on-accent);
		font-weight: var(--font-weight-bold);
	}

	.action:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.message-form {
		display: grid;
		gap: var(--space-8);
		padding-top: var(--space-8);
		border-top: 1px solid var(--color-border);
	}

	label {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
	}

	input {
		width: 100%;
		min-height: var(--control-min);
		padding: 0 var(--space-12);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-text);
		font: inherit;
		font-size: var(--font-size-14);
		box-sizing: border-box;
	}

	input:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.form-actions {
		display: flex;
		gap: var(--space-8);
	}

	.sent {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
	}

	.user {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		text-align: center;
	}

	@media (min-width: 1920px) {
		.device {
			font-size: var(--font-size-20);
		}

		.action {
			min-height: var(--control-tv);
			font-size: var(--font-size-16);
		}
	}
</style>
