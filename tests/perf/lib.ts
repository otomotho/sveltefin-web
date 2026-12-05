import type { Page, Response } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

export interface Budget {
	readonly base: number;
	readonly budget: number;
}

export interface Budgets {
	readonly measured: string;
	readonly runtime: string;
	readonly bundle: { readonly initialJsGzip: Budget; readonly initialCssGzip: Budget };
	readonly routes: Record<
		string,
		{ readonly jsGzip: Budget; readonly largestChunkGzip: Budget }
	>;
	readonly firstScreenMs: Record<string, Budget>;
	readonly heap: { readonly grid500Bytes: Budget };
	readonly filter: { readonly mutations: Budget };
	readonly frames4k: { readonly ratioUnder40ms: Budget };
	/** Décalage de mise en page cumulé avant interaction (équivalent CLS). */
	readonly cls: { readonly videoPage: Budget; readonly hlsPage: Budget };
}

/** Budgets committés, lus par les specs : une seule source de vérité. */
export function loadBudgets(): Budgets {
	return JSON.parse(readFileSync(new URL('../../perf/budgets.json', import.meta.url), 'utf8'));
}

/** Taille gzip niveau 9, la même règle que le budget de bundle du job `build`. */
export function gzipSize(buffer: Buffer): number {
	return gzipSync(buffer, { level: 9 }).length;
}

export interface JsResponse {
	readonly url: string;
	readonly gzip: number;
	readonly bytes: number;
}

/**
 * Démarre la collecte des `.js` d'une navigation.
 *
 * `initial` est l'ensemble des URLs référencées par `index.html` : tout le
 * reste est le chunk propre à la route. On lit le corps de chaque réponse
 * (obligatoire avant la fermeture de la page) et on recompresse localement :
 * la mesure ne dépend pas de la compression du serveur de test.
 */
export function collectJs(page: Page): () => Promise<JsResponse[]> {
	const pending: Array<Promise<JsResponse | null>> = [];

	page.on('response', (response: Response) => {
		const url = new URL(response.url());
		if (!url.pathname.endsWith('.js')) return;
		pending.push(
			response
				.body()
				.then((body) => ({
					url: url.pathname,
					gzip: gzipSize(body),
					bytes: body.length
				}))
				.catch(() => null)
		);
	});

	return async () => {
		const collected = await Promise.all(pending);
		return collected.filter((entry): entry is JsResponse => entry !== null);
	};
}

/** URLs de JS référencées par `index.html` (modulepreload, script, imports dynamiques). */
export function initialJsPaths(indexHtml: string): Set<string> {
	const refs = new Set<string>();
	for (const match of indexHtml.matchAll(/(?:href|src)="([^"]+)"|import\("([^"]+)"\)/g)) {
		const ref = match[1] ?? match[2];
		if (!ref?.endsWith('.js')) continue;
		// `paths.relative` produit des refs relatives ; `serve-static` les sert
		// sous `/web/`, comme le navigateur les demande.
		refs.add(`/web/${ref.replace(/^\.\//, '')}`);
	}
	return refs;
}

/** Somme gzip d'une liste de réponses, dédoublonnée par URL. */
export function sumGzip(entries: readonly JsResponse[]): number {
	const byUrl = new Map<string, number>();
	for (const entry of entries) byUrl.set(entry.url, entry.gzip);
	return [...byUrl.values()].reduce((total, size) => total + size, 0);
}

/** Plus gros chunk qui n'est pas dans le bundle initial (chunk de route). */
export function largestRouteChunk(
	entries: readonly JsResponse[],
	initial: ReadonlySet<string>
): number {
	const byUrl = new Map<string, number>();
	for (const entry of entries) {
		if (!initial.has(entry.url)) byUrl.set(entry.url, entry.gzip);
	}
	return Math.max(0, ...byUrl.values());
}

/**
 * Temps d'affichage du premier écran : `performance.now()` au moment où le
 * marqueur de l'écran devient visible. Mesuré dans la page (pas de Lighthouse),
 * donc reproductible et indépendant du réseau.
 */
export async function firstScreenMs(page: Page): Promise<number> {
	return page.evaluate(() => performance.now());
}

/**
 * Pose un repère `addInitScript` : `performance.now()` du document. Sans lui,
 * `performance.now()` tardif mesure le temps depuis le début du document
 * courant, ce qui est déjà l'origine de navigation.
 */
export async function markDocumentStart(page: Page): Promise<void> {
	await page.addInitScript(() => {
		(window as unknown as { __perfDocumentStart?: number }).__perfDocumentStart =
			performance.now();
	});
}

export function elapsedSinceDocumentStart(page: Page): Promise<number> {
	return page.evaluate(() => {
		const start = (window as unknown as { __perfDocumentStart?: number }).__perfDocumentStart;
		return performance.now() - (start ?? 0);
	});
}
