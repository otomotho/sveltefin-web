// Traduction d'une erreur en message d'interface sûr.
//
// On ne lit jamais `error.message` : il peut contenir une URL, un en-tête ou un jeton.
// Seule la catégorie normalisée (`kind`) de `ApiRequestError` est reconnue, par
// structure — le module d'états n'importe donc pas la couche API (bundle initial).
// Toute autre valeur tombe sur un message générique.

export type SafeErrorKind =
	| 'unauthorized'
	| 'notFound'
	| 'server'
	| 'network'
	| 'timeout'
	| 'aborted';

const SAFE_KINDS: ReadonlySet<string> = new Set([
	'unauthorized',
	'notFound',
	'server',
	'network',
	'timeout',
	'aborted'
]);

export function safeErrorKind(error: unknown): SafeErrorKind | null {
	if (typeof error !== 'object' || error === null) return null;

	const kind = (error as { kind?: unknown }).kind;
	return typeof kind === 'string' && SAFE_KINDS.has(kind) ? (kind as SafeErrorKind) : null;
}

/** Clé i18n du message ; `App.ErrorGeneric` quand la catégorie est inconnue. */
export function errorMessageKey(error: unknown): string {
	switch (safeErrorKind(error)) {
		case 'network':
			return 'App.ErrorNetwork';
		case 'timeout':
			return 'App.ErrorTimeout';
		case 'server':
			return 'App.ErrorServer';
		case 'unauthorized':
			return 'App.ErrorUnauthorized';
		case 'notFound':
			return 'App.ErrorNotFound';
		default:
			return 'App.ErrorGeneric';
	}
}
