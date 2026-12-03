// Point d'entrée des écrans de médiathèques du dashboard (#57).

export {
	COLLECTION_TYPES,
	collectionTypeLabelKey,
	type CollectionTypeOption
} from './collection-types.js';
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
