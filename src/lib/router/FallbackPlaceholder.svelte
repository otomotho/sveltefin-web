<script lang="ts">
	let { path, hash }: { path: string; hash: string } = $props();
</script>

<main class="fallback-page" data-testid="route-fallback">
	<p class="eyebrow">Navigation</p>
	<h1>Route introuvable</h1>
	<p class="lede">
		Aucune entrée de la table ne correspond à <code>{hash}</code>. L’URL a été conservée pour que le
		lien reste partageable.
	</p>
	<dl class="route-facts">
		<div>
			<dt>Hash demandé</dt>
			<dd><code>{hash}</code></dd>
		</div>
		<div>
			<dt>Chemin normalisé</dt>
			<dd><code>{path.length > 0 ? path : '(racine)'}</code></dd>
		</div>
	</dl>
	<a class="home-link" href="#/home">Retour à l’accueil</a>
</main>

<style>
	.fallback-page {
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
		.fallback-page {
			padding-right: var(--space-24);
			padding-left: var(--space-24);
		}

		h1 {
			font-size: var(--font-size-40);
		}
	}

	@media (min-width: 1024px) {
		.fallback-page {
			padding-right: var(--space-32);
			padding-left: var(--space-32);
		}
	}
</style>
