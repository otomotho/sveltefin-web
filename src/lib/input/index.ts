// Entrées du client (#17) : clavier, télécommande, media keys.
//
// Le contrat de navigation spatiale complète (focus TV) appartient à #71 ;
// ce module pose seulement le mapping, les portées et l'API de handlers.

export {
	GLOBAL_KEY_BINDINGS,
	PLAYER_KEY_BINDINGS,
	isEditableTarget,
	resolveInputAction,
	type InputAction,
	type InputKeyScope
} from './keymap.js';

export {
	MEDIA_SESSION_ACTIONS,
	applyMediaMetadata,
	bindMediaSession,
	type BindMediaSessionOptions,
	type MediaSessionActionName,
	type MediaSessionBinding,
	type MediaSessionLike,
	type MediaSessionMetadata,
	type PlaybackCommands
} from './media-session.js';

export {
	InputService,
	createInputService,
	getInputService,
	setInputService,
	type InputActionEvent,
	type InputEventSource,
	type InputHandler,
	type InputScope,
	type InputServiceOptions
} from './service.svelte.js';
