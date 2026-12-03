<script lang="ts">
	import { onMount, untrack } from 'svelte';

	import { probeServerPage, type ServerPageProbe } from '#lib/api/index.js';
	import { getI18nStore } from '#lib/i18n/runtime.js';
	import type { MatchedResolution } from '#lib/router/match.js';
	import Loading from '#lib/ui/states/Loading.svelte';

	import { configurationPageUrl } from './model.js';

	let {
		resolution,
		base = undefined
	}: {
		resolution: MatchedResolution;
		/** Base du client (par défaut celle du document, `…/web/`). */
		base?: string;
	} = $props();

	const i18n = getI18nStore();
	const { pageName, pageUrl } = untrack(() => {
		const queryName = resolution.query.name;
		const name =
			typeof queryName === 'string' ? queryName : (resolution.rawQuery.get('name') ?? '');
		return { pageName: name, pageUrl: configurationPageUrl(name, base ?? undefined) };
	});

	let probe = $state<ServerPageProbe | 'loading'>(pageName ? 'loading' : 'missing');

	onMount(() => {
		if (!pageName) {
			probe = 'missing';
			return;
		}

		void probeServerPage(pageUrl).then((result) => {
			probe = result;
		});
	});
</script>

<section class="configuration" aria-labelledby="plugin-configuration-title">
	<header class="header">
		<a class="back" href="#/dashboard/plugins">{i18n.t('App.PluginBackToPlugins')}</a>
		<h1 id="plugin-configuration-title">{i18n.t('App.PluginConfigurationFrameTitle')}</h1>
	</header>

	{#if probe === 'loading'}
		<Loading label={i18n.t('App.PluginConfigurationFrameTitle')} />
	{:else if probe === 'missing'}
		<div class="notice" role="alert">
			<p>{i18n.t('App.PluginConfigurationPageMissing')}</p>
			<a class="button" href="#/dashboard/plugins">{i18n.t('App.PluginBackToPlugins')}</a>
		</div>
	{:else if probe === 'error'}
		<div class="notice" role="alert">
			<p>{i18n.t('App.PluginConfigurationPageUnavailable')}</p>
			<a class="button" href="#/dashboard/plugins">{i18n.t('App.PluginBackToPlugins')}</a>
		</div>
	{:else}
		<!--
			Contrat de l'issue #60 : la page est servie par Jellyfin, jamais
			réimplémentée. On l'affiche telle quelle, avec ses scripts, dans une
			iframe de même origine (`/web/configurationpage?name=…`).
		-->
		<iframe
			class="frame"
			title={i18n.t('App.PluginConfigurationFrameTitle')}
			src={pageUrl}
			loading="eager"
		></iframe>
	{/if}
</section>

<style>
	.configuration {
		display: flex;
		flex-direction: column;
		gap: var(--space-16);
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-24) var(--space-16) var(--space-32);
		box-sizing: border-box;
	}

	.header {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.back {
		align-self: flex-start;
		color: var(--color-text-muted);
		font-size: var(--font-size-14);
	}

	.back:hover {
		color: var(--color-text);
	}

	h1 {
		margin: 0;
		font-size: var(--font-size-24);
		line-height: var(--line-height-tight);
		text-wrap: balance;
	}

	.frame {
		width: 100%;
		min-height: 70vh;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.notice {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-16);
		max-width: 62ch;
		padding: var(--space-24);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}

	.notice p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--font-size-16);
		line-height: var(--line-height-body);
	}

	.button {
		display: inline-flex;
		align-items: center;
		min-height: var(--control-min);
		padding: 0 var(--space-16);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-text);
		font-size: var(--font-size-14);
		font-weight: var(--font-weight-bold);
		text-decoration: none;
	}

	.button:hover {
		border-color: var(--color-accent);
		background: var(--color-surface-raised);
	}

	@media (min-width: 640px) {
		.configuration {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-32);
		}
	}

	@media (min-width: 1024px) {
		.configuration {
			padding: var(--space-32) var(--space-32) var(--space-48);
		}

		.frame {
			min-height: 76vh;
		}
	}
</style>
