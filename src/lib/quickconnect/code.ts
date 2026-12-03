/**
 * Code de connexion rapide : six chiffres, produit par le serveur.
 *
 * Le code est **affiché** par cet appareil et **saisi** sur un appareil déjà
 * connecté. On le normalise donc de façon défensive (le serveur envoie
 * `"482913"`), et on l'annonce chiffre par chiffre : lu comme un entier, six
 * chiffres deviennent un nombre illisible pour un lecteur d'écran.
 */
export const QUICK_CONNECT_CODE_LENGTH = 6;

/** Chiffres uniquement, tronqués à la longueur du code. */
export function normalizeCode(raw: string): string {
	return raw.replace(/\D/g, '').slice(0, QUICK_CONNECT_CODE_LENGTH);
}

export function isCompleteCode(code: string): boolean {
	return code.length === QUICK_CONNECT_CODE_LENGTH && /^\d+$/.test(code);
}

/** Affichage : `482913` → `482 913` (groupe de trois, chiffres tabulaires en CSS). */
export function formatCode(code: string): string {
	if (code.length !== QUICK_CONNECT_CODE_LENGTH) return code;

	return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** Annonce vocale : `482913` → `4 8 2 9 1 3`. */
export function spellCode(code: string): string {
	return code.split('').join(' ');
}
