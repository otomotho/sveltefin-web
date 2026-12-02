<script lang="ts">
	import { getI18nStore } from '#lib/i18n/runtime.js';

	import type { QueryValue, MatchedResolution } from './match.js';

	let { resolution }: { resolution: MatchedResolution } = $props();

	const i18n = getI18nStore();

	const paramEntries = $derived(Object.entries(resolution.params));
	const queryEntries = $derived(Object.entries(resolution.query));

	function formatValue(value: QueryValue): string {
		return typeof value === 'string' ? value : JSON.stringify(value);
	}
</script>

<main class="placeholder-page" data-testid="route-placeholder" data-route-id={resolution.route.id}>
	<p class="eyebrow">{resolution.route.group} · {resolution.route.access}</p>
	<h1>{resolution.route.title}</h1>
	<p class="lede">{i18n.t('App.RouteNotImplemented')}</p>

	<dl class="route-facts">
		<div>
			<dt>{i18n.t('App.Route')}</dt>
			<dd><code>#/{resolution.path}</code></dd>
		</div>
		<div>
			<dt>{i18n.t('App.Identifier')}</dt>
			<dd><code>{resolution.route.id}</code></dd>
		</div>
		<div>
			<dt>{i18n.t('App.Template')}</dt>
			<dd><code>{resolution.route.path}</code></dd>
		</div>
		{#if paramEntries.length > 0}
			<div>
				<dt>{i18n.t('App.Parameters')}</dt>
				<dd>
					{#each paramEntries as [key, value] (key)}
						<code>{key}={value}</code>
					{/each}
				</dd>
			</div>
		{/if}
		{#if queryEntries.length > 0}
			<div>
				<dt>{i18n.t('App.TypedQuery')}</dt>
				<dd>
					{#each queryEntries as [key, value] (key)}
						<code>{key}={formatValue(value)}</code>
					{/each}
				</dd>
			</div>
		{/if}
	</dl>

	<a class="home-link" href="#/home">{i18n.t('App.GoHome')}</a>
</main>

<style>
	.placeholder-page {
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-48) var(--space-16) var(--space-32);
	}

	.eyebrow {
		margin: 0 0 var(--space-12);
		color: var(--color-accent-text);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-32);
		line-height: var(--line-height-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.lede {
		max-width: 62ch;
		margin: var(--space-16) 0 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-20);
	}

	.route-facts {
		display: grid;
		gap: var(--space-12);
		max-width: 62ch;
		margin: var(--space-32) 0 0;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		box-shadow: var(--shadow-card);
	}

	.route-facts div {
		display: grid;
		grid-template-columns: minmax(9rem, auto) 1fr;
		gap: var(--space-12);
		align-items: baseline;
	}

	dt {
		color: var(--color-text-muted);
		font-size: var(--font-size-12);
		font-weight: var(--font-weight-bold);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	dd {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-8);
		margin: 0;
		min-width: 0;
	}

	code {
		padding: 0 var(--space-4);
		border-radius: var(--space-4);
		background: var(--color-accent-soft);
		color: var(--color-text);
		font-size: var(--font-size-14);
		overflow-wrap: anywhere;
	}

	.home-link {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		margin-top: var(--space-32);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.home-link:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 640px) {
		.placeholder-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.placeholder-page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
