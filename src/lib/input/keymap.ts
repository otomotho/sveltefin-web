// Mapping clavier du client, repris de `jellyfin-web@6d967b1`.
//
// Deux portées :
// - `global` : la navigation et les touches média du shell (flèches, Entrée,
//   Retour, lecture/pause, seek, volume, accueil, recherche) ;
// - `player` : les raccourcis du lecteur vidéo (`keyboardNavigation.js` +
//   `controllers/playback/video/index.js`) qui **surchargent** les flèches :
//   gauche/droite deviennent seek, haut/bas règlent le volume.
//
// `resolveInputAction` est pur : aucun état, aucun accès DOM. Le service
// (`service.svelte.ts`) décide ensuite s'il faut livrer l'action ou laisser le
// comportement natif (champ texte).

export type InputAction =
	| 'up'
	| 'down'
	| 'left'
	| 'right'
	| 'select'
	| 'back'
	| 'play'
	| 'pause'
	| 'playpause'
	| 'stop'
	| 'seekbackward'
	| 'seekforward'
	| 'previoustrack'
	| 'nexttrack'
	| 'volumeup'
	| 'volumedown'
	| 'togglemute'
	| 'fullscreen'
	| 'home'
	| 'search';

/** Portées d'enregistrement : le lecteur est prioritaire sur la route. */
export type InputKeyScope = 'global' | 'player';

/**
 * Touches globales. Les valeurs sont des codes de la référence
 * (`keyboardNavigation.js`) et les mêmes noms `event.code` que les navigateurs.
 */
export const GLOBAL_KEY_BINDINGS: Readonly<Record<string, InputAction>> = Object.freeze({
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right',
	Enter: 'select',
	NumpadEnter: 'select',
	Escape: 'back',
	BrowserBack: 'back',
	MediaPlay: 'play',
	MediaPause: 'pause',
	MediaPlayPause: 'playpause',
	MediaStop: 'stop',
	MediaRewind: 'seekbackward',
	MediaFastForward: 'seekforward',
	MediaTrackPrevious: 'previoustrack',
	MediaTrackNext: 'nexttrack',
	AudioVolumeUp: 'volumeup',
	AudioVolumeDown: 'volumedown',
	AudioVolumeMute: 'togglemute',
	BrowserHome: 'home',
	Find: 'search'
});

/** Surcharges du lecteur, appliquées devant le mapping global. */
export const PLAYER_KEY_BINDINGS: Readonly<Record<string, InputAction>> = Object.freeze({
	Space: 'playpause',
	KeyK: 'playpause',
	KeyJ: 'seekbackward',
	KeyL: 'seekforward',
	KeyF: 'fullscreen',
	KeyM: 'togglemute',
	ArrowLeft: 'seekbackward',
	ArrowRight: 'seekforward',
	ArrowUp: 'volumeup',
	ArrowDown: 'volumedown'
});

function keyCandidates(event: KeyboardEvent): string[] {
	const candidates: string[] = [];

	if (event.code) candidates.push(event.code);
	// `event.key` est le seul renseigné par certains navigateurs TV pour les
	// touches média ; l'espace vaut `' '` et doit se lire comme `Space`.
	const key = event.key === ' ' ? 'Space' : event.key;
	if (key && !candidates.includes(key)) candidates.push(key);

	return candidates;
}

/**
 * Rend l'action associée à la touche, ou `null`.
 * Les combinaisons avec Ctrl/Alt/Meta/Maj ne sont jamais interceptées : elles
 * appartiennent au navigateur ou au système (raccourcis, sélection de texte).
 */
export function resolveInputAction(
	event: KeyboardEvent,
	scope: InputKeyScope = 'global'
): InputAction | null {
	if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;

	const candidates = keyCandidates(event);

	if (scope === 'player') {
		for (const candidate of candidates) {
			const action = PLAYER_KEY_BINDINGS[candidate];
			if (action) return action;
		}
	}

	for (const candidate of candidates) {
		const action = GLOBAL_KEY_BINDINGS[candidate];
		if (action) return action;
	}

	return null;
}

/**
 * Vrai quand la cible est un champ de saisie. Toutes les balises `input`
 * comptent, y compris les boutons : le service laisse alors le comportement
 * natif intact (seule l'action `back` reste globale).
 */
export function isEditableTarget(target: EventTarget | null): boolean {
	if (!target || typeof Element === 'undefined' || !(target instanceof Element)) return false;

	const tag = target.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;

	if ((target as HTMLElement).isContentEditable) return true;

	return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** Types d'`input` qui ne sont pas des champs de texte (navigation native). */
const NON_TEXT_INPUT_TYPES = new Set([
	'button',
	'checkbox',
	'color',
	'file',
	'hidden',
	'image',
	'radio',
	'range',
	'reset',
	'submit'
]);

/**
 * Vrai pour un champ de saisie monoligne. En mode TV, Haut/Bas peut alors
 * quitter le champ (la référence capture ces deux flèches même dans un champ) ;
 * Gauche/Droite restent au caret, un `select`/`textarea` garde son natif.
 */
export function isSingleLineTextInput(target: EventTarget | null): boolean {
	if (!target || typeof Element === 'undefined' || !(target instanceof Element)) return false;
	if (target.tagName !== 'INPUT') return false;

	const type = (target as HTMLInputElement).type?.toLowerCase() || 'text';
	return !NON_TEXT_INPUT_TYPES.has(type);
}
