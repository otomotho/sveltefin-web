// Navigation spatiale TV — adapter DOM.
//
// Le clavier TV ne tabule pas : les flèches déplacent le focus dans l'espace.
// La géométrie est pure (`spatial.ts`) ; ce module collecte les cibles réelles,
// choisit la portée (dialogue modal ouvert, sinon la page), déplace le focus et
// fait suivre le scroll. Aucun piège de focus : au bord, la flèche est consommée
// mais le focus ne bouge pas.

import { getFocusableElements } from './focus-trap.js';
import { nearestInDirection, type FocusRect, type SpatialDirection } from './spatial.js';

const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"]';

function rectOf(element: Element): FocusRect {
	const box = element.getBoundingClientRect();
	return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
}

/**
 * Vrai si l'élément est réellement atteignable : pas d'ancêtre inerte/masqué,
 * dimensions non nulles, et pas un élément fixe garé hors du viewport (le lien
 * d'évitement de la première frame ne doit jamais être la première cible).
 */
export function isSpatiallyVisible(element: HTMLElement): boolean {
	if (element.closest('[inert], [aria-hidden="true"], [hidden], [data-spatial-skip]')) return false;

	const style = getComputedStyle(element);
	if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
		return false;
	}

	if (typeof element.checkVisibility === 'function' && !element.checkVisibility()) return false;

	const box = element.getBoundingClientRect();
	if (box.width <= 0 || box.height <= 0) return false;

	if (typeof window !== 'undefined' && style.position === 'fixed') {
		const outside =
			box.right < 0 || box.left > window.innerWidth || box.bottom < 0 || box.top > window.innerHeight;
		if (outside) return false;
	}

	return true;
}

/** Dernier dialogue modal visible — celui du dessus — ou `document.body`. */
export function getSpatialScope(active: Element | null = document.activeElement): HTMLElement {
	const dialogs = Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).filter(
		isSpatiallyVisible
	);
	const top = dialogs.at(-1);
	if (top && !top.contains(active)) return top;
	return top ?? document.body;
}

/** Candidats focusables visibles de la portée, dans l'ordre du DOM. */
export function collectSpatialCandidates(scope: HTMLElement): HTMLElement[] {
	return getFocusableElements(scope).filter(isSpatiallyVisible);
}

/** Amène l'élément à l'écran, sans saut diagonal, et lui donne le focus. */
export function focusSpatially(element: HTMLElement | null): boolean {
	if (!element) return false;

	element.focus({ preventScroll: true });
	element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	return true;
}

/** Première cible de la page : le contenu, jamais le bandeau ni le lien d'évitement. */
function firstContentCandidate(scope: HTMLElement, candidates: readonly HTMLElement[]): HTMLElement | null {
	const main = document.getElementById('main-content');
	if (main && scope.contains(main)) {
		const inMain = collectSpatialCandidates(main);
		if (inMain.length > 0) return inMain[0];
	}
	return candidates[0] ?? null;
}

/**
 * Région spatiale du focus actif. On reste dans le contenu pour les flèches
 * horizontales (une carte ne saute pas dans le bandeau à droite) ; les flèches
 * verticales peuvent sortir de la région (haut depuis la première rangée).
 */
function regionOf(active: HTMLElement | null): HTMLElement | null {
	if (!active) return null;
	if (active.closest('#main-content')) return document.getElementById('main-content');
	if (active.closest('header, [role="banner"]')) {
		return active.closest<HTMLElement>('header, [role="banner"]');
	}
	return null;
}

/**
 * Déplace le focus d'une case dans `direction`.
 * Retourne vrai quand l'action a été traitée (déplacement ou bord atteint) ;
 * faux seulement si la portée ne contient aucune cible.
 */
export function moveFocusSpatially(direction: SpatialDirection): boolean {
	const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	const scope = getSpatialScope(active);
	const candidates = collectSpatialCandidates(scope);

	if (candidates.length === 0) return false;

	// Focus sur `<main>`, `<body>` ou un élément non tabulable : on entre dans le contenu.
	if (!active || !candidates.includes(active)) {
		return focusSpatially(firstContentCandidate(scope, candidates));
	}

	const source = rectOf(active);
	const region = regionOf(active);
	const withinRegion =
		region && region !== document.body ? collectSpatialCandidates(region) : candidates;

	const inRegion = nearestInDirection(source, withinRegion.map(rectOf), direction);
	if (inRegion !== null) {
		return focusSpatially(withinRegion[inRegion] ?? null);
	}

	// Horizontales : jamais de sortie de la région (pas de saut dans le bandeau).
	if (direction === 'left' || direction === 'right') return true;

	// Verticales : le bandeau reste atteignable depuis la première rangée, et le
	// contenu depuis le bandeau. On retombe alors sur la portée complète.
	const index = nearestInDirection(source, candidates.map(rectOf), direction);
	if (index === null) return true;

	return focusSpatially(candidates[index] ?? null);
}

/**
 * Première cible d'un conteneur déjà visible dans le viewport (sinon la
 * première). Après une navigation SPA le scroll restauré peut placer le haut du
 * contenu hors écran : on ne donne pas le focus à une cible invisible.
 */
export function focusFirstInViewport(container: HTMLElement | null): boolean {
	if (!container) return false;

	const candidates = collectSpatialCandidates(container);
	const inViewport = candidates.find((element) => {
		const box = element.getBoundingClientRect();
		return box.bottom > 0 && box.top < window.innerHeight;
	});

	return focusSpatially(inViewport ?? candidates[0] ?? null);
}

/** Première cible visible d'un conteneur (OSD, dialogue, tiroir). */
export function focusFirstSpatially(container: HTMLElement | null): boolean {
	if (!container) return false;
	return focusSpatially(collectSpatialCandidates(container)[0] ?? null);
}
