/**
 * Erreurs de la couche API, normalisées en un type discriminé.
 *
 * Un appelant doit pouvoir décider sans lire le message : `error.kind` vaut
 * `unauthorized` pour un 401, `notFound` pour un 404, etc. Le statut HTTP est
 * conservé quand il existe ; il est absent pour les pannes sans réponse.
 */
export type ApiErrorKind =
	'unauthorized' | 'notFound' | 'server' | 'network' | 'timeout' | 'aborted';

export function isApiError(value: unknown): value is ApiRequestError {
	return value instanceof ApiRequestError;
}

export class ApiRequestError extends Error {
	readonly kind: ApiErrorKind;
	/** Statut HTTP quand le serveur a répondu, sinon `undefined`. */
	readonly status?: number;
	/** Chemin demandé (jamais l'URL complète ni un jeton). */
	readonly path: string;
	/** Message d'origine, nettoyé des en-têtes et de la configuration. */
	readonly causeText?: string;

	constructor(
		kind: ApiErrorKind,
		path: string,
		options: { status?: number; causeText?: string } = {}
	) {
		super(describe(kind, path, options.status));
		this.name = 'ApiRequestError';
		this.kind = kind;
		this.path = path;
		this.status = options.status;
		this.causeText = options.causeText;
	}
}

function describe(kind: ApiErrorKind, path: string, status?: number): string {
	switch (kind) {
		case 'unauthorized':
			return `Non autorisé (${status ?? 401}) sur ${path}`;
		case 'notFound':
			return `Introuvable (${status ?? 404}) sur ${path}`;
		case 'server':
			return `Erreur serveur (${status ?? 'inconnu'}) sur ${path}`;
		case 'network':
			return `Erreur réseau sur ${path}`;
		case 'timeout':
			return `Délai dépassé sur ${path}`;
		case 'aborted':
			return `Requête annulée sur ${path}`;
	}
}

interface HttpErrorLike {
	code?: string;
	message?: string;
	response?: { status?: number };
}

function readHttpError(caught: unknown): HttpErrorLike {
	if (typeof caught === 'object' && caught !== null) {
		return caught as HttpErrorLike;
	}

	return { message: String(caught) };
}

function isTimeout(error: HttpErrorLike): boolean {
	if (error.code === 'ETIMEDOUT') return true;

	return error.code === 'ECONNABORTED' && /timeout/i.test(error.message ?? '');
}

function isCancel(error: HttpErrorLike, signal?: AbortSignal): boolean {
	if (signal?.aborted) return true;

	return error.code === 'ERR_CANCELED' || /canceled|cancelled/i.test(error.message ?? '');
}

/**
 * Transforme n'importe quelle panne (Axios, erreur native, annulation) en
 * `ApiRequestError`. Ne recopie jamais la configuration de la requête : elle
 * contient les en-têtes, donc le jeton.
 */
export function normalizeApiError(
	caught: unknown,
	path: string,
	signal?: AbortSignal
): ApiRequestError {
	if (caught instanceof ApiRequestError) return caught;

	const error = readHttpError(caught);
	const causeText = error.message;

	if (isCancel(error, signal)) {
		return new ApiRequestError('aborted', path, { causeText });
	}

	if (isTimeout(error)) {
		return new ApiRequestError('timeout', path, { causeText });
	}

	const status = error.response?.status;
	if (status !== undefined) {
		if (status === 401) return new ApiRequestError('unauthorized', path, { status, causeText });
		if (status === 404) return new ApiRequestError('notFound', path, { status, causeText });

		return new ApiRequestError('server', path, { status, causeText });
	}

	return new ApiRequestError('network', path, { causeText });
}
