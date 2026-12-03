/**
 * Modèle de l'écran `#/dashboard/keys` (#65) : clés API du serveur.
 *
 * La référence (`jellyfin-web@6d967b1`, `apps/dashboard/routes/keys/index.tsx`)
 * liste `getKeys` et crée une clé par nom. Différence assumée par l'issue : le
 * secret n'est **jamais réaffiché** dans la table — il est révélé une seule fois,
 * juste après la création, puis oublié par l'écran. Le jeton reste donc en
 * mémoire le temps de la révocation, jamais dans un stockage persistant.
 */
import type { AuthenticationInfo } from '#lib/api/index.js';

/**
 * Clé apparue entre deux lectures de la liste. La comparaison porte sur le
 * jeton (jamais affiché) et non sur le nom : la référence autorise les doublons
 * de nom et le serveur crée bien deux clés distinctes.
 */
export function findCreatedKey(
	before: readonly AuthenticationInfo[],
	after: readonly AuthenticationInfo[],
	appName: string
): AuthenticationInfo | undefined {
	const known = new Set(before.map((entry) => entry.AccessToken).filter(Boolean));
	const candidates = after.filter(
		(entry) => entry.AccessToken && !known.has(entry.AccessToken) && entry.AppName === appName
	);

	if (candidates.length === 0) return undefined;

	return candidates.reduce((latest, entry) =>
		dateValue(entry) > dateValue(latest) ? entry : latest
	);
}

function dateValue(entry: AuthenticationInfo): number {
	const time = entry.DateCreated ? new Date(entry.DateCreated).getTime() : Number.NaN;
	return Number.isNaN(time) ? 0 : time;
}

/** Date de publication d'une clé, même format `Pp` que la référence. */
export function formatKeyDate(value: string | undefined, locale: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short'
	}).format(date);
}

/** Clé de liste stable pour `{#each}` : le jeton n'est jamais rendu. */
export function keyIdentity(entry: AuthenticationInfo, index: number): string {
	return entry.AccessToken ?? `${entry.AppName ?? 'key'}-${entry.DateCreated ?? index}`;
}
