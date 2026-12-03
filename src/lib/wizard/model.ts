/**
 * Données accumulées par l'assistant, validation par étape et garde de
 * navigation.
 *
 * Les règles de validation et de garde sont pures : les écrans et le store les
 * partagent, et les tests les couvrent sans DOM. Les messages sont des clés de
 * traduction, jamais du texte en dur.
 */

import { WIZARD_STEPS, type WizardStepId } from './steps.js';

export interface LibraryDraft {
	name: string;
	path: string;
	/** `movies`, `tvshows`, `music`… ou `''` tant que rien n'est choisi. */
	collectionType: string;
	/** Langue des métadonnées propre à la bibliothèque ; vide = défaut global. */
	metadataLanguage: string;
}

export interface WizardData {
	serverName: string;
	uiCulture: string;
	username: string;
	password: string;
	passwordConfirm: string;
	libraryDraft: LibraryDraft;
	preferredMetadataLanguage: string;
	metadataCountryCode: string;
	enableRemoteAccess: boolean;
}

export type WizardFieldErrors = Readonly<Record<string, string>>;

export function emptyLibraryDraft(): LibraryDraft {
	return { name: '', path: '', collectionType: '', metadataLanguage: '' };
}

export const EMPTY_WIZARD_DATA: WizardData = Object.freeze({
	serverName: '',
	uiCulture: '',
	username: '',
	password: '',
	passwordConfirm: '',
	libraryDraft: Object.freeze(emptyLibraryDraft()),
	preferredMetadataLanguage: '',
	metadataCountryCode: '',
	enableRemoteAccess: true
}) as WizardData;

export function validateStart(data: WizardData): WizardFieldErrors {
	const errors: Record<string, string> = {};
	if (data.serverName.trim().length === 0) {
		errors.serverName = 'App.WizardServerNameRequired';
	}
	return errors;
}

export function validateUser(data: WizardData): WizardFieldErrors {
	const errors: Record<string, string> = {};
	const username = data.username.trim();

	if (username.length === 0 || username === 'root') {
		errors.username = 'App.WizardUsernameRequired';
	}
	if (data.password.length === 0) {
		errors.password = 'App.WizardPasswordRequired';
	}
	if (data.password.length > 0 && data.password !== data.passwordConfirm) {
		errors.passwordConfirm = 'PasswordMatchError';
	}
	return errors;
}

export function validateLibraryDraft(draft: LibraryDraft): WizardFieldErrors {
	const errors: Record<string, string> = {};
	if (draft.name.trim().length === 0) {
		errors.name = 'App.WizardLibraryNameRequired';
	}
	if (draft.path.trim().length === 0) {
		errors.path = 'App.WizardLibraryPathRequired';
	}
	if (draft.collectionType.length === 0) {
		errors.collectionType = 'App.WizardLibraryTypeRequired';
	}
	return errors;
}

export function validateSettings(data: WizardData): WizardFieldErrors {
	const errors: Record<string, string> = {};
	if (data.preferredMetadataLanguage.trim().length === 0) {
		errors.preferredMetadataLanguage = 'App.WizardLanguageRequired';
	}
	if (data.metadataCountryCode.trim().length === 0) {
		errors.metadataCountryCode = 'App.WizardCountryRequired';
	}
	return errors;
}

/** Complétude observée sur le serveur (ou en mémoire pour l'accès distant). */
export function isStepComplete(
	step: WizardStepId,
	data: WizardData,
	completed: readonly WizardStepId[]
): boolean {
	switch (step) {
		case 'wizard-start':
			return data.serverName.trim().length > 0;
		case 'wizard-user': {
			const username = data.username.trim();
			return username.length > 0 && username !== 'root';
		}
		case 'wizard-library':
			return true;
		case 'wizard-settings':
			// Les métadonnées n'ont de sens qu'une fois le serveur nommé : sur un
			// serveur vierge, les valeurs par défaut ne valent pas validation.
			return (
				data.serverName.trim().length > 0 &&
				data.preferredMetadataLanguage.trim().length > 0 &&
				data.metadataCountryCode.trim().length > 0
			);
		case 'wizard-remoteaccess':
		case 'wizard-finish':
			return completed.includes(step);
	}
}

/**
 * Une étape est accessible si ses prérequis obligatoires sont complets.
 * La médiathèque reste facultative (la référence permet de terminer sans
 * bibliothèque) ; l'accès distant et la fin sont marqués dans la session.
 */
export function canEnterStep(
	step: WizardStepId,
	data: WizardData,
	completed: readonly WizardStepId[]
): boolean {
	switch (step) {
		case 'wizard-start':
			return true;
		case 'wizard-user':
			return isStepComplete('wizard-start', data, completed);
		case 'wizard-library':
		case 'wizard-settings':
			return (
				isStepComplete('wizard-start', data, completed) &&
				isStepComplete('wizard-user', data, completed)
			);
		case 'wizard-remoteaccess':
			return (
				isStepComplete('wizard-start', data, completed) &&
				isStepComplete('wizard-user', data, completed) &&
				isStepComplete('wizard-settings', data, completed)
			);
		case 'wizard-finish':
			return (
				isStepComplete('wizard-start', data, completed) &&
				isStepComplete('wizard-user', data, completed) &&
				isStepComplete('wizard-settings', data, completed) &&
				isStepComplete('wizard-remoteaccess', data, completed)
			);
	}
}

/**
 * Étape où envoyer un visiteur qui demande une étape non accessible.
 * Les prérequis sont testés dans l'ordre de la référence ; une étape déjà
 * accessible n'est jamais remplacée par une autre.
 */
export function redirectTarget(
	requested: WizardStepId,
	data: WizardData,
	completed: readonly WizardStepId[]
): WizardStepId {
	if (!isStepComplete('wizard-start', data, completed)) return 'wizard-start';
	if (!isStepComplete('wizard-user', data, completed)) return 'wizard-user';
	if (!isStepComplete('wizard-settings', data, completed)) return 'wizard-settings';

	// L'écran final exige l'accès distant, même si l'étape bibliothèque est sautable.
	if (
		requested === 'wizard-finish' &&
		!isStepComplete('wizard-remoteaccess', data, completed)
	) {
		return 'wizard-remoteaccess';
	}

	return requested;
}

/** Première étape réellement incomplète, pour la reprise. */
export function firstIncompleteStep(
	data: WizardData,
	completed: readonly WizardStepId[]
): WizardStepId {
	for (const step of WIZARD_STEPS) {
		if (step.required && !isStepComplete(step.id, data, completed)) return step.id;
	}
	return 'wizard-finish';
}
