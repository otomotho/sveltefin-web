// Direction du document, comme `checkAndProcessDir` de la référence : `dir` sur `<html>`
// et `<body>`, plus `lang` sur `<html>` pour les lecteurs d'écran et les règles CSS `:lang`.

import { FALLBACK_LOCALE, isRtlLocale, resolveLocale } from './locales.js';
import type { Direction } from './types.js';

/**
 * Pose `lang` et `dir` sur le document, retourne la direction appliquée.
 * Le layout dépend de cette direction via `[dir='rtl']` / `:dir(rtl)`.
 */
export function applyDocumentDirection(
	doc: Document = document,
	code: string = FALLBACK_LOCALE
): Direction {
	const locale = resolveLocale(code, []);
	const direction: Direction = isRtlLocale(locale) ? 'rtl' : 'ltr';

	doc.documentElement.setAttribute('lang', locale);
	doc.documentElement.setAttribute('dir', direction);
	doc.body?.setAttribute('dir', direction);

	return direction;
}
