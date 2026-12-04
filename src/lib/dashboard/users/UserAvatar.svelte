<script lang="ts">
	/**
	 * Avatar d'un compte (#56).
	 *
	 * Les initiales sont **toujours rendues** sous l'image : si l'image primaire
	 * répond 404 (ou n'existe pas), l'image est retirée au premier `error` et les
	 * initiales restent seules. Même schéma que le repli des logos de plugins.
	 */
	import type { JellyfinApiClient, UserDto } from '#lib/api/index.js';

	let {
		user,
		client = null,
		size = 64,
		src = undefined
	}: {
		user: UserDto;
		client?: JellyfinApiClient | null;
		/** Diamètre CSS en pixels ; l'URL demande le double pour les écrans HiDPI. */
		size?: number;
		/**
		 * Aperçu local prioritaire (data URL du fichier choisi, page profil #45).
		 * Dès qu'il est retiré, l'URL serveur — porteuse du nouveau `PrimaryImageTag` —
		 * reprend la main : c'est le cache-busting.
		 */
		src?: string;
	} = $props();

	const initials = $derived(userInitials(user.Name));
	const imageUrl = $derived(
		src ??
			(user.PrimaryImageTag && client
				? client.getUserImageUrl(user, { width: Math.round(size * 2) })
				: undefined)
	);

	let failed = $state(false);

	$effect(() => {
		// Une nouvelle URL (ou un autre utilisateur) réarme l'image.
		void imageUrl;
		failed = false;
	});

	function userInitials(name: string | null | undefined): string {
		const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';

		const first = parts[0]?.[0] ?? '';
		const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';

		return `${first}${last}`.toLocaleUpperCase();
	}
</script>

<span class="user-avatar" data-testid="user-avatar" style={`--avatar-size: ${size}px`}>
	<span class="initials" data-testid="user-avatar-initials" aria-hidden="true">{initials}</span>

	{#if imageUrl && !failed}
		<img
			src={imageUrl}
			alt=""
			width={size}
			height={size}
			loading="lazy"
			onerror={() => (failed = true)}
		/>
	{/if}
</span>

<style>
	.user-avatar {
		position: relative;
		display: grid;
		place-items: center;
		flex: none;
		width: var(--avatar-size);
		height: var(--avatar-size);
		overflow: hidden;
		border-radius: 50%;
		background: var(--color-accent-soft);
		color: var(--color-accent-text);
		font-size: calc(var(--avatar-size) * 0.4);
		font-weight: var(--font-weight-bold);
		line-height: 1;
	}

	.initials {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
	}

	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
