/**
 * Modèle du formulaire `#/dashboard/networking`.
 *
 * Les champs et leur regroupement reprennent `NetworkConfiguration` de la
 * référence (`src/apps/dashboard/routes/networking/index.tsx`). Le formulaire
 * garde les valeurs numériques en chaînes pour pouvoir signaler une saisie
 * invalide sans la perdre ; `applyNetworkSettings` convertit au moment de
 * l'écriture.
 */
import type { NetworkConfiguration } from '#lib/api/index.js';

export interface PublishedServerUris {
	internal?: string;
	external?: string;
	all?: string;
}

export interface NetworkSettings {
	baseUrl: string;
	enableHttps: boolean;
	requireHttps: boolean;
	certificatePath: string;
	certificatePassword: string;
	internalHttpPort: string;
	internalHttpsPort: string;
	publicHttpPort: string;
	publicHttpsPort: string;
	autoDiscovery: boolean;
	enableIPv4: boolean;
	enableIPv6: boolean;
	enableRemoteAccess: boolean;
	localNetworkSubnets: string;
	localNetworkAddresses: string;
	knownProxies: string;
	remoteIPFilter: string;
	remoteIPFilterBlacklist: boolean;
	useSamePublishedUri: boolean;
	publishedServerUri: string;
	internalPublishedServerUri: string;
	externalPublishedServerUri: string;
}

export type NetworkField = keyof NetworkSettings;
export type NetworkValidationCode = 'port' | 'baseUrl' | 'certificatePath';

export interface NetworkValidationIssue {
	readonly field: NetworkField;
	readonly code: NetworkValidationCode;
}

export const PORT_FIELDS = [
	'internalHttpPort',
	'internalHttpsPort',
	'publicHttpPort',
	'publicHttpsPort'
] as const satisfies readonly NetworkField[];

/**
 * Champs dont la modification n'est prise en compte qu'au redémarrage du
 * serveur. Tous les réglages de cet écran configurent les sockets du serveur :
 * le formulaire le signale dès qu'une valeur diffère de celle chargée.
 */
export const RESTART_FIELDS = [
	'baseUrl',
	'enableHttps',
	'requireHttps',
	'certificatePath',
	'certificatePassword',
	'internalHttpPort',
	'internalHttpsPort',
	'publicHttpPort',
	'publicHttpsPort',
	'autoDiscovery',
	'enableIPv4',
	'enableIPv6',
	'enableRemoteAccess',
	'localNetworkSubnets',
	'localNetworkAddresses',
	'knownProxies',
	'remoteIPFilter',
	'remoteIPFilterBlacklist',
	'useSamePublishedUri',
	'publishedServerUri',
	'internalPublishedServerUri',
	'externalPublishedServerUri'
] as const satisfies readonly NetworkField[];

export function splitString(value: string | null | undefined): string[] {
	if (!value) return [];

	return value
		.split(',')
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

export function formatList(values: readonly string[] | undefined): string {
	return values?.join(', ') ?? '';
}

/** Décode `PublishedServerUriBySubnet` comme `features/networking/utils.ts`. */
export function getPublishedServerUris(uris: readonly string[]): PublishedServerUris {
	if (uris.length === 1 && !uris[0].includes('=')) {
		return { all: uris[0] };
	}

	const published: PublishedServerUris = {};
	for (const part of uris) {
		const [type, value] = part.split('=');
		if (type === 'internal' || type === 'external' || type === 'all') published[type] = value;
	}

	return published;
}

/** Encode `PublishedServerUriBySubnet` comme `features/networking/utils.ts`. */
export function encodePublishedServerUris(uris: PublishedServerUris): string[] {
	if (uris.all) return [`all=${uris.all}`];

	const encoded: string[] = [];
	if (uris.internal) encoded.push(`internal=${uris.internal}`);
	if (uris.external) encoded.push(`external=${uris.external}`);

	return encoded;
}

export function readNetworkSettings(configuration: NetworkConfiguration): NetworkSettings {
	const published = getPublishedServerUris(configuration.PublishedServerUriBySubnet ?? []);
	const useSamePublishedUri =
		published.all !== undefined ||
		(published.internal === undefined && published.external === undefined);

	return {
		baseUrl: configuration.BaseUrl ?? '',
		enableHttps: configuration.EnableHttps ?? false,
		requireHttps: configuration.RequireHttps ?? false,
		certificatePath: configuration.CertificatePath ?? '',
		certificatePassword: configuration.CertificatePassword ?? '',
		internalHttpPort: String(configuration.InternalHttpPort ?? ''),
		internalHttpsPort: String(configuration.InternalHttpsPort ?? ''),
		publicHttpPort: String(configuration.PublicHttpPort ?? ''),
		publicHttpsPort: String(configuration.PublicHttpsPort ?? ''),
		autoDiscovery: configuration.AutoDiscovery ?? false,
		enableIPv4: configuration.EnableIPv4 ?? false,
		enableIPv6: configuration.EnableIPv6 ?? false,
		enableRemoteAccess: configuration.EnableRemoteAccess ?? false,
		localNetworkSubnets: formatList(configuration.LocalNetworkSubnets),
		localNetworkAddresses: formatList(configuration.LocalNetworkAddresses),
		knownProxies: formatList(configuration.KnownProxies),
		remoteIPFilter: formatList(configuration.RemoteIPFilter),
		remoteIPFilterBlacklist: configuration.IsRemoteIPFilterBlacklist ?? false,
		useSamePublishedUri,
		publishedServerUri: published.all ?? '',
		internalPublishedServerUri: published.internal ?? '',
		externalPublishedServerUri: published.external ?? ''
	};
}

/**
 * Applique les champs du formulaire à la configuration chargée.
 *
 * Les options que l'écran n'expose pas (`IgnoreVirtualInterfaces`,
 * `VirtualInterfaceNames`, `EnablePublishedServerUriByRequest`…) sont
 * conservées : la référence les renvoyait à leurs valeurs par défaut en
 * reconstruisant l'objet complet, ce qui effaçait des réglages serveur valides.
 */
export function applyNetworkSettings(
	configuration: NetworkConfiguration,
	settings: NetworkSettings
): NetworkConfiguration {
	const published: PublishedServerUris = settings.useSamePublishedUri
		? { all: settings.publishedServerUri }
		: {
				internal: settings.internalPublishedServerUri,
				external: settings.externalPublishedServerUri
			};

	return {
		...configuration,
		BaseUrl: settings.baseUrl,
		EnableHttps: settings.enableHttps,
		RequireHttps: settings.requireHttps,
		CertificatePath: settings.certificatePath,
		CertificatePassword: settings.certificatePassword,
		InternalHttpPort: Number.parseInt(settings.internalHttpPort, 10),
		InternalHttpsPort: Number.parseInt(settings.internalHttpsPort, 10),
		PublicHttpPort: Number.parseInt(settings.publicHttpPort, 10),
		PublicHttpsPort: Number.parseInt(settings.publicHttpsPort, 10),
		AutoDiscovery: settings.autoDiscovery,
		EnableIPv4: settings.enableIPv4,
		EnableIPv6: settings.enableIPv6,
		EnableRemoteAccess: settings.enableRemoteAccess,
		LocalNetworkSubnets: splitString(settings.localNetworkSubnets),
		LocalNetworkAddresses: splitString(settings.localNetworkAddresses),
		KnownProxies: splitString(settings.knownProxies),
		RemoteIPFilter: splitString(settings.remoteIPFilter),
		IsRemoteIPFilterBlacklist: settings.remoteIPFilterBlacklist,
		PublishedServerUriBySubnet: encodePublishedServerUris(published)
	};
}

function isValidPort(value: string): boolean {
	if (!/^\d+$/.test(value)) return false;

	const port = Number(value);
	return port >= 1 && port <= 65535;
}

function hasControlCharacter(value: string): boolean {
	for (const character of value) {
		const code = character.codePointAt(0) ?? 0;
		if (code < 32 || code === 127) return true;
	}

	return false;
}

function isValidBaseUrl(value: string): boolean {
	if (value === '') return true;
	if (value === '/') return true;
	if (!value.startsWith('/') || value.endsWith('/')) return false;
	if (value.includes('//')) return false;
	if (value.includes('?') || value.includes('#')) return false;

	return !/\s/.test(value);
}

function isValidCertificatePath(value: string): boolean {
	if (value === '') return true;
	if (hasControlCharacter(value)) return false;

	return /^(?:\/|[A-Za-z]:[\\/])/.test(value);
}

/** Valide les champs avant tout appel réseau. */
export function validateNetworkSettings(settings: NetworkSettings): NetworkValidationIssue[] {
	const issues: NetworkValidationIssue[] = [];

	for (const field of PORT_FIELDS) {
		if (!isValidPort(settings[field])) issues.push({ field, code: 'port' });
	}
	if (!isValidBaseUrl(settings.baseUrl)) issues.push({ field: 'baseUrl', code: 'baseUrl' });
	if (!isValidCertificatePath(settings.certificatePath)) {
		issues.push({ field: 'certificatePath', code: 'certificatePath' });
	}

	return issues;
}

/** Vrai dès qu'un champ réseau diffère de la configuration chargée. */
export function hasRestartPending(settings: NetworkSettings, loaded: NetworkSettings): boolean {
	return RESTART_FIELDS.some((field) => settings[field] !== loaded[field]);
}
