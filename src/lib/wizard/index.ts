/**
 * Assistant de premier lancement (`#/wizard/*`, issue #53).
 *
 * Les six écrans sont enregistrés dans `SCREEN_REGISTRY` ; ce module expose la
 * machine d'état, l'ordre des étapes, les validations pures et le client sans
 * jeton qu'ils partagent.
 */
export { createWizardClient } from './client.js';
export {
	EMPTY_WIZARD_DATA,
	canEnterStep,
	emptyLibraryDraft,
	firstIncompleteStep,
	isStepComplete,
	redirectTarget,
	validateLibraryDraft,
	validateSettings,
	validateStart,
	validateUser,
	type LibraryDraft,
	type WizardData,
	type WizardFieldErrors
} from './model.js';
export {
	defaultWizardNavigate,
	WizardPageController,
	type WizardNavigate,
	type WizardPageErrorKind
} from './page.svelte.js';
export {
	WIZARD_STEPS,
	hashForStep,
	nextStepId,
	previousStepId,
	stepIndex,
	stepNumber,
	wizardStep,
	type WizardStep,
	type WizardStepId
} from './steps.js';
export {
	WizardError,
	WizardStore,
	createWizardStore,
	getWizardStore,
	isWizardError,
	setWizardStore,
	type WizardErrorKind,
	type WizardStatus
} from './store.svelte.js';
