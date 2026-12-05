// Mapping clavier du client, repris de `jellyfin-web@6d967b1` et aligné sur
// `keyboardNavigation.js@4be956d` pour les `keyCode` des télécommandes TV.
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
 * Touches globales. Les valeurs sont des noms de la référence
 * (`keyboardNavigation.js`) ; la plupart sont aussi des `event.code` de
 * navigateur. `Back` et `GamepadA` n'existent que via la table `keyCode`
 * ci-dessous.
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
	/** Nom produit par le `keyCode` 461 (webOS) et 10009 (Tizen). */
	Back: 'back',
	/** Nom produit par le `keyCode` 195 (GamepadA, UWP WebView). */
	GamepadA: 'select',
	MediaPlay: 'play',
	MediaPause: 'pause',
	/** Touche Pause physique (`event.code === 'Pause'`) et `keyCode` 19. */
	Pause: 'pause',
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

/**
 * `keyCode` legacy de la référence (`KeyNames` + `KeyAliases` de
 * `keyboardNavigation.js@4be956d`), traduits en noms de touches.
 *
 * `keyCode` est déprécié mais reste la seule information de certaines
 * télécommandes : LG webOS 6 envoie un `code` vide et Samsung Tizen 4/5 un
 * `code` invalide — sans cette table, le bouton pause ne fait rien. La liste
 * est reprise telle quelle de la référence (aucun code ajouté).
 */
export const LEGACY_KEYCODE_NAMES: Readonly<Record<number, string>> = Object.freeze({
	13: 'Enter',
	19: 'Pause',
	27: 'Escape',
	37: 'ArrowLeft',
	38: 'ArrowUp',
	39: 'ArrowRight',
	40: 'ArrowDown',
	// Section UWP WebView de la référence (navigation / gamepad Xbox).
	138: 'ArrowUp', // NavigationUp
	139: 'ArrowDown', // NavigationDown
	140: 'ArrowLeft', // NavigationLeft
	141: 'ArrowRight', // NavigationRight
	195: 'GamepadA',
	196: 'Escape', // GamepadB
	203: 'ArrowUp', // GamepadDPadUp
	204: 'ArrowDown', // GamepadDPadDown
	205: 'ArrowLeft', // GamepadDPadLeft
	206: 'ArrowRight', // GamepadDPadRight
	211: 'ArrowUp', // GamepadLeftThumbUp
	212: 'ArrowDown', // GamepadLeftThumbDown
	213: 'ArrowRight', // GamepadLeftThumbRight
	214: 'ArrowLeft', // GamepadLeftThumbLeft
	// Touches média et retour des télécommandes Tizen/webOS.
	412: 'MediaRewind',
	413: 'MediaStop',
	415: 'MediaPlay',
	417: 'MediaFastForward',
	461: 'Back', // webOS
	10009: 'Back', // Tizen
	10232: 'MediaTrackPrevious',
	10233: 'MediaTrackNext',
	10252: 'MediaPlayPause'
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

	// La référence lit `KeyNames[event.keyCode]` **avant** `event.code` : c'est
	// la seule source pour les télécommandes qui n'envoient qu'un `keyCode`.
	const legacy = LEGACY_KEYCODE_NAMES[event.keyCode];
	if (legacy) candidates.push(legacy);

	if (event.code && !candidates.includes(event.code)) candidates.push(event.code);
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
