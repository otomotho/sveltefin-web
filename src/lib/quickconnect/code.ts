/**
 * Code de connexion rapide : six chiffres, affichés par l'appareil à connecter
 * et **saisis ici** par l'utilisateur déjà connecté.
 *
 * La copie se fait à la main depuis un autre écran : espaces, espaces
 * insécables et tirets arrivent, et la saisie peut dépasser six chiffres. La
 * normalisation est donc défensive ; le serveur ne reçoit que des chiffres.
 */
export const QUICK_CONNECT_CODE_LENGTH = 6;

/** Chiffres uniquement, tronqués à la longueur du code. */
export function normalizeCode(raw: string): string {
	return raw.replace(/\D/g, '').slice(0, QUICK_CONNECT_CODE_LENGTH);
}

export function isCompleteCode(code: string): boolean {
	return code.length === QUICK_CONNECT_CODE_LENGTH && /^\d+$/.test(code);
}
