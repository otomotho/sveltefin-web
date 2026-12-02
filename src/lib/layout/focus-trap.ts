// Piège de focus du drawer.
//
// Un dialogue modal doit garder la tabulation à l'intérieur : Tab depuis le dernier
// élément revient au premier, Maj+Tab depuis le premier va au dernier. Les éléments
// désactivés, masqués ou retirés de l'ordre de tabulation (`tabindex="-1"`) sont
// ignorés.

const FOCUSABLE_SELECTOR = [
	'a[href]',
	'area[href]',
	'button:not([disabled])',
	'input:not([disabled]):not([type="hidden"])',
	'select:not([disabled])',
	'textarea:not([disabled])',
	'iframe',
	'summary',
	'audio[controls]',
	'video[controls]',
	'[contenteditable]:not([contenteditable="false"])',
	'[tabindex]'
].join(',');

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
	if (!container) return [];

	return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
		(element) => !element.hasAttribute('hidden') && element.tabIndex >= 0
	);
}

/**
 * Piège la touche Tab dans `container`. Retourne vrai quand l'événement a été
 * intercepté (la tabulation a été réécrite vers une extrémité).
 */
export function trapTabKey(container: HTMLElement | null, event: KeyboardEvent): boolean {
	if (!container || event.key !== 'Tab') return false;

	const focusables = getFocusableElements(container);
	if (focusables.length === 0) {
		event.preventDefault();
		container.focus();
		return true;
	}

	const first = focusables[0];
	const last = focusables[focusables.length - 1];
	const active = document.activeElement;

	if (event.shiftKey) {
		if (active === first || !container.contains(active)) {
			event.preventDefault();
			last.focus();
			return true;
		}
		return false;
	}

	if (active === last || !container.contains(active)) {
		event.preventDefault();
		first.focus();
		return true;
	}

	return false;
}
