// Normalisation des hash d'URL : `#/…`, `#!/…`, `/!…` et anciens `*.html`.
//
// La référence (jellyfin-web@6d967b1) traite ces variantes à deux endroits :
// - `components/router/BangRedirect.tsx` pour `#!/…`, `/!…` et `!…` ;
// - `components/router/FallbackRoute.tsx` pour les suffixes `.html` et les anciens
//   chemins `wizard<étape>.html`.
// Ce module reproduit ces règles sans dépendre de React Router, puis applique les
// alias de chemins de `legacy-urls.ts` (ancien catalogue de plugins, anciens
// `wizard<étape>` listés dans `PUBLIC_PATHS`).
import { legacyAliasFor } from './legacy-urls.js';

export interface NormalizedHash {
	/** Hash d'origine (ou chemin nu) tel que fourni. */
	readonly input: string;
	/** Chemin canonique, sans slash initial ni final, segments décodés. */
	readonly path: string;
	/** Query string parsée, y compris les clés inconnues de la table. */
	readonly query: URLSearchParams;
	/** Hash normalisé, avant résolution de route par défaut. */
	readonly hash: string;
	/** Vrai si `hash` diffère de l'entrée : l'URL doit être remplacée. */
	readonly changed: boolean;
}

function extractHash(input: string): string {
	const hashIndex = input.indexOf('#');
	if (hashIndex >= 0) return input.slice(hashIndex);
	// Une URL absolue sans hash ne désigne aucune route : on retombe sur la racine.
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) return '';
	return input;
}

/** Reproduit BangRedirect : `#!/x` et `#/!/x` deviennent `#/x`. */
function stripBang(path: string): string {
	if (path.startsWith('!/')) return path.slice(1);
	if (path.startsWith('/!/')) return path.slice(2);
	if (path.startsWith('/!')) return `/${path.slice(2)}`;
	if (path.startsWith('!')) return path.slice(1);
	return path;
}

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function normalizePath(rawPath: string): string {
	const segments = stripBang(rawPath)
		.split('/')
		.filter((segment) => segment.length > 0)
		.map(decodeSegment);

	// FallbackRoute : une URL `…/page.html` est redirigée vers `…/page`.
	const last = segments.at(-1);
	if (last !== undefined && /\.html$/i.test(last)) {
		const stripped = last.slice(0, -5);
		if (stripped.length === 0) segments.pop();
		else segments[segments.length - 1] = stripped;
	}

	// FallbackRoute : `wizardstart.html` → `wizard/start` (ancien format).
	if (segments.length === 1) {
		const legacyWizard = /^wizard([a-z0-9-]+)$/i.exec(segments[0]);
		if (legacyWizard) {
			segments.splice(0, 1, 'wizard', legacyWizard[1].toLowerCase());
		}
	}

	// Alias de chemins de la référence (ancien catalogue de plugins, anciens
	// `wizard<étape>` sans `.html`). Un alias pointe toujours vers une route
	// concrète : aucun alias ne référence un autre alias (test dédié).
	return legacyAliasFor(segments.join('/')) ?? segments.join('/');
}

export function buildHash(path: string, query: URLSearchParams = new URLSearchParams()): string {
	const queryString = query.toString();
	return `#/${path}${queryString.length > 0 ? `?${queryString}` : ''}`;
}

export function normalizeHash(input: string): NormalizedHash {
	const extracted = extractHash(input);
	const raw = extracted.startsWith('#') ? extracted.slice(1) : extracted;
	const queryIndex = raw.indexOf('?');
	const rawPath = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
	const rawQuery = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';

	const path = normalizePath(rawPath);
	const query = new URLSearchParams(rawQuery);
	const hash = buildHash(path, query);

	return {
		input: extracted,
		path,
		query,
		hash,
		changed: hash !== extracted
	};
}
