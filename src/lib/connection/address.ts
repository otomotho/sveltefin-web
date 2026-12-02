import type { StoredServer } from './types.js';
import { ConnectionMode } from './types.js';

const HAS_PROTOCOL = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Rogne, corrige la casse du protocole et retire les slashes finaux. */
export function normalizeAddress(address: string): string {
	const value = address
		.trim()
		.replace(/^Http:/, 'http:')
		.replace(/^Https:/, 'https:');

	const stripped = value.replace(/\/+$/, '');
	return /^[a-z][a-z0-9+.-]*:$/i.test(stripped) ? value : stripped;
}

/**
 * URLs à essayer pour une adresse, comme `connectToAddress` de la référence :
 * sans protocole, `https://` d'abord puis `http://`.
 */
export function candidateUrls(address: string): string[] {
	const normalized = normalizeAddress(address);
	if (HAS_PROTOCOL.test(normalized)) return [normalized];

	return [`https://${normalized}`, `http://${normalized}`];
}

/** Adresse à utiliser pour reconnecter un serveur mémorisé. */
export function getServerAddress(server: StoredServer): string | undefined {
	switch (server.LastConnectionMode) {
		case ConnectionMode.Local:
			return server.LocalAddress;
		case ConnectionMode.Manual:
			return server.ManualAddress;
		case ConnectionMode.Remote:
			return server.RemoteAddress;
		default:
			return server.ManualAddress || server.LocalAddress || server.RemoteAddress;
	}
}

function parseUrl(address: string): URL | null {
	const candidate = HAS_PROTOCOL.test(address) ? address : `http://${address}`;
	try {
		return new URL(candidate);
	} catch {
		return null;
	}
}

function hostnameOf(address: string): string | null {
	const host = parseUrl(address)?.hostname.toLowerCase();
	return host || null;
}

/**
 * Une adresse est locale si elle ne sort pas du LAN : loopback, RFC1918,
 * link-local, `.local` ou nom d'hôte sans point (`guinness`).
 */
export function isLocalAddress(address: string): boolean {
	const host = hostnameOf(address);
	if (!host) return false;

	const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
	if (bare === 'localhost' || bare === '::1' || bare.endsWith('.localhost')) return true;
	if (bare.endsWith('.local')) return true;

	const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bare);
	if (ipv4) {
		const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
		if (a === 127 || a === 10 || a === 0) return true;
		if (a === 192 && b === 168) return true;
		if (a === 172 && b >= 16 && b <= 31) return true;
		if (a === 169 && b === 254) return true;
		return false;
	}

	// Nom court (résolu par le DNS local / mDNS) : pas de point.
	return !bare.includes('.');
}

/**
 * Classe l'adresse réellement utilisée en `local`/`public`.
 * Une adresse annoncée dans `LocalAddress` par le serveur est locale même si
 * son nom a un point (`jellyfin.example.tld` derrière un reverse proxy LAN).
 */
export function classifyAddress(
	address: string,
	info: { LocalAddress?: string } = {}
): 'local' | 'public' {
	const announced = info.LocalAddress ? hostnameOf(info.LocalAddress) : null;
	const used = hostnameOf(address);
	if (announced && used && announced === used) return 'local';

	return isLocalAddress(address) ? 'local' : 'public';
}
