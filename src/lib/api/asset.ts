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
