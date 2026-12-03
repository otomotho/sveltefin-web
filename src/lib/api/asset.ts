/**
 * Téléchargement d'un asset binaire de l'application (données pdf.js).
 *
 * Les assets statiques (`/web/pdfjs/…`) ne passent pas par l'API Jellyfin : pas
 * de trace, pas de retry, pas de décodage JSON. On garde malgré tout `axios` et
 * cette couche, parce que le lint interdit `fetch` hors de `src/lib/api/`.
 */
import axios from 'axios';

export async function fetchAssetBytes(url: string): Promise<Uint8Array> {
	try {
		const response = await axios.get<ArrayBuffer>(url, {
			responseType: 'arraybuffer',
			timeout: 30_000,
			headers: { Accept: '*/*' }
		});
		return new Uint8Array(response.data);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Asset introuvable : ${url} (${message})`, { cause: error });
	}
}

/**
 * Sonde une page servie par le serveur hors API JSON (page de configuration
 * d'un plugin). Le serveur répond `404` quand le plugin n'a pas de page : on
 * doit le savoir avant de monter une iframe vide. Une panne réseau ou un statut
 * inattendu rendent `error`, jamais une exception.
 */
export type ServerPageProbe = 'ok' | 'missing' | 'error';

export interface ProbeServerPageOptions {
	readonly timeoutMs?: number;
}

export async function probeServerPage(
	url: string,
	{ timeoutMs = 10_000 }: ProbeServerPageOptions = {}
): Promise<ServerPageProbe> {
	try {
		const response = await axios.get(url, {
			responseType: 'text',
			timeout: timeoutMs,
			headers: { Accept: 'text/html, */*' },
			// La sonde observe le statut : un 404 est une réponse, pas une panne.
			validateStatus: () => true
		});

		if (response.status >= 200 && response.status < 300) return 'ok';
		if (response.status === 404) return 'missing';
		return 'error';
	} catch {
		return 'error';
	}
}
