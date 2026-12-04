// Point d'entrée des écrans de médiathèques du dashboard (#57).

export {
	applyLibrarySettings,
	EMBEDDED_SUBTITLE_OPTIONS,
	isLibraryOptionVisible,
	isRefreshActive,
	libraryCapabilities,
	readLibrarySettings,
	REFRESH_INTERVAL_OPTIONS,
	validateLibrarySettings,
	validateMediaPath,
	type LibraryCapabilities,
	type LibraryOptionId,
	type LibrarySettings,
	type LibrarySettingsErrors,
	type MediaPathError
} from './editor.js';
export {
	COLLECTION_TYPES,
	collectionTypeLabelKey,
	type CollectionTypeOption
} from './collection-types.js';
export {
	createLibraryEditorStore,
	LibraryEditorStore,
	LIBRARY_SCAN_POLL_INTERVAL_MS,
	type AddPathResult,
	type CreateLibraryEditorStoreOptions,
	type LibraryEditorApi,
	type LibraryEditorStatus,
	type LibraryEditorTimer,
	type LibraryScanOutcome,
	type LibraryScanState,
	type SaveSettingsResult
} from './editor-store.svelte.js';
export {
	applyDisplaySettings,
	applyMetadataSettings,
	applyNfoSettings,
	IMAGE_RESOLUTION_OPTIONS,
	readDisplaySettings,
	readMetadataSettings,
	readNfoSettings,
	validateMetadataSettings,
	type DateAddedBehavior,
	type DisplaySettings,
	type ImageResolutionOption,
	type MetadataSettings,
	type MetadataSettingsErrors,
	type NfoSettings
} from './settings.js';
export {
	createLibrariesStore,
	LibrariesStore,
	validateLibraryDraft,
	type AddLibraryResult,
	type CreateLibrariesStoreOptions,
	type LibrariesStatus,
	type LibraryDraft,
	type LibraryDraftErrors
} from './store.svelte.js';
