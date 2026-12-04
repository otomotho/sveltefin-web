// Gestion des erreurs côté client (SvelteKit).
//
// Sans ce hook, SvelteKit journalise l'erreur brute dans la console (`console.error`)
// pour toute erreur de kind `unknown`, avec sa pile et parfois des données de la
// requête. En production, on ne journalise rien : la frontière de route affiche déjà
// un message traduit et sûr.
//
// En développement seulement, on journalise une version **assainie** — nom, message
// et pile — pour ne pas perdre la trace d'un écran cassé. L'objet d'erreur complet
// n'est jamais passé au logger : ni requête, ni corps, ni propriétés arbitraires.

import type { HandleClientError } from '@sveltejs/kit/hooks';

import { installPolyfills } from '#lib/polyfills.js';

// Avant tout module applicatif : la cible basse (ADR-0012) peut manquer de
// fonctions ES2020+ utilisées par le routeur, i18n et les stores.
installPolyfills();

export interface SanitizedClientError {
	name: string;
	message: string;
	stack: string | undefined;
}

export interface ClientErrorLogger {
	error: (...args: unknown[]) => void;
}

const DEV = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);

/** Réduit une erreur à ses champs de diagnostic, sans objet ni propriété sensible. */
export function sanitizeClientError(error: unknown): SanitizedClientError {
	if (error instanceof Error) {
		return { name: error.name, message: error.message, stack: error.stack };
	}

	return { name: 'Error', message: 'Unknown client error', stack: undefined };
}

/** Journalise uniquement en DEV, et uniquement la forme assainie. */
export function reportClientError(error: unknown, logger: ClientErrorLogger, dev: boolean): void {
	if (!dev) return;
	logger.error('[client]', sanitizeClientError(error));
}

export const handleError: HandleClientError = ({ error }) => {
	reportClientError(error, console, DEV);

	return { message: 'An unexpected error occurred.' };
};
