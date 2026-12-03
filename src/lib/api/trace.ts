/**
 * Trace des appels HTTP de la couche API.
 *
 * Le harnais dual-run (#7) compare la séquence des appels entre la référence et
 * notre build : méthode, chemin, query, statut, durée. Rien d'autre n'est
 * exporté — en particulier jamais d'en-têtes, donc jamais de jeton.
 *
 * Silencieuse par défaut : le client n'émet que si l'appelant fournit un
 * `ApiTraceSink`.
 */
export type ApiTraceQueryValue = string | string[];

export interface ApiTraceEntry {
	/** Méthode HTTP en majuscules (`GET`, `POST`, …). */
	readonly method: string;
	/** Chemin seul, sans origine ni query (`/Users/Me`, `/Items/<id>`). */
	readonly path: string;
	/** Query normalisée, sans clé sensible, tableaux conservés. */
	readonly query: Readonly<Record<string, ApiTraceQueryValue>>;
	/** Statut HTTP, ou `null` quand aucune réponse n'est arrivée. */
	readonly status: number | null;
	/** Durée de l'essaie en millisecondes. */
	readonly durationMs: number;
}

export type ApiTraceSink = (entry: ApiTraceEntry) => void;

const SENSITIVE_KEY = /token|api[_-]?key|password|secret|positionticks/i;

function toQueryValue(value: unknown): ApiTraceQueryValue | undefined {
	if (value === undefined || value === null) return undefined;
	if (Array.isArray(value)) return value.map((item) => String(item));
	if (typeof value === 'object') return undefined;

	return String(value);
}

/**
 * Ne garde que les paramètres de query sérialisables et retire toute clé qui
 * pourrait transporter un secret **ou une position de lecture** (`*PositionTicks`,
 * #36 : le harnais de parité n'a pas à voir où l'utilisateur en est). Les
 * tableaux restent des tableaux pour que le comparateur voie exactement la
 * forme envoyée (`sortBy=…` répété).
 */
export function sanitizeQuery(params: object | undefined): Record<string, ApiTraceQueryValue> {
	const query: Record<string, ApiTraceQueryValue> = {};
	if (!params) return query;

	for (const [key, raw] of Object.entries(params)) {
		if (SENSITIVE_KEY.test(key)) continue;

		const value = toQueryValue(raw);
		if (value !== undefined) query[key] = value;
	}

	return query;
}
