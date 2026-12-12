/**
 * Décisions pures de l'écran « mot de passe oublié », alignées sur
 * `jellyfin-web@0a580ce` (`src/apps/legacy/routes/session/forgotPassword`).
 *
 * Le serveur répond par une `ForgotPasswordAction` ; l'écran en déduit le
 * message à afficher et la navigation à proposer. Ce module ne fait aucun appel
 * réseau, ce qui rend les quatre branches testables sans serveur.
 */
import { ForgotPasswordAction, type ForgotPasswordResult } from '../api/index.js';

export type ForgotPasswordOutcome =
	/** `ContactAdmin` : aucun envoi possible, l'utilisateur doit voir un admin. */
	| { readonly kind: 'contact-admin' }
	/** `InNetworkRequired` : la réinitialisation exige le réseau local. */
	| { readonly kind: 'in-network' }
	/** `PinCode` avec un `PinFile` URL : redirection vers le fournisseur externe. */
	| { readonly kind: 'pin-redirect'; readonly url: string }
	/** `PinCode` avec un fichier local : saisir le PIN à l'écran dédié. */
	| { readonly kind: 'pin-file'; readonly pinFile: string | null }
	/** Réponse sans action connue : ne pas naviguer, afficher une erreur. */
	| { readonly kind: 'unknown' };

/** URL absolue http(s) : même critère que `isValidUrl` de la référence. */
export function isHttpUrl(value: string | null | undefined): boolean {
	if (!value) return false;

	try {
		const parsed = new URL(value);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:';
	} catch {
		return false;
	}
}

/** Traduit `ForgotPasswordResult.Action` en décision d'écran. */
export function classifyForgotPasswordResult(
	result: ForgotPasswordResult
): ForgotPasswordOutcome {
	switch (result.Action) {
		case ForgotPasswordAction.ContactAdmin:
			return { kind: 'contact-admin' };
		case ForgotPasswordAction.InNetworkRequired:
			return { kind: 'in-network' };
		case ForgotPasswordAction.PinCode:
			if (isHttpUrl(result.PinFile)) {
				return { kind: 'pin-redirect', url: result.PinFile! };
			}
			return { kind: 'pin-file', pinFile: result.PinFile ?? null };
		default:
			return { kind: 'unknown' };
	}
}
