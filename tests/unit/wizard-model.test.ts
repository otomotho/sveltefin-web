import { describe, expect, it } from 'bun:test';

import {
	EMPTY_WIZARD_DATA,
	WIZARD_STEPS,
	canEnterStep,
	hashForStep,
	isStepComplete,
	nextStepId,
	previousStepId,
	redirectTarget,
	validateLibraryDraft,
	validateSettings,
	validateStart,
	validateUser,
	type WizardData,
	type WizardStepId
} from '#lib/wizard/index.js';

function data(overrides: Partial<WizardData> = {}): WizardData {
	return { ...EMPTY_WIZARD_DATA, ...overrides };
}

describe('assistant — ordre des étapes', () => {
	it('suit la chaîne de la référence : start → user → library → settings → remoteaccess → finish', () => {
		expect(WIZARD_STEPS.map((step) => step.id)).toEqual([
			'wizard-start',
			'wizard-user',
			'wizard-library',
			'wizard-settings',
			'wizard-remoteaccess',
			'wizard-finish'
		]);
		expect(WIZARD_STEPS.map((step) => step.hash)).toEqual([
			'#/wizard/start',
			'#/wizard/user',
			'#/wizard/library',
			'#/wizard/settings',
			'#/wizard/remoteaccess',
			'#/wizard/finish'
		]);
	});

	it('donne l’étape précédente et suivante, sans déborder', () => {
		expect(nextStepId('wizard-start')).toBe('wizard-user');
		expect(nextStepId('wizard-settings')).toBe('wizard-remoteaccess');
		expect(nextStepId('wizard-finish')).toBeNull();
		expect(previousStepId('wizard-user')).toBe('wizard-start');
		expect(previousStepId('wizard-start')).toBeNull();
		expect(hashForStep('wizard-library')).toBe('#/wizard/library');
	});
});

describe('assistant — validation par étape', () => {
	it('exige un nom de serveur non vide', () => {
		expect(validateStart(data()).serverName).toBe('App.WizardServerNameRequired');
		expect(validateStart(data({ serverName: '   ' })).serverName).toBe(
			'App.WizardServerNameRequired'
		);
		expect(validateStart(data({ serverName: 'Maison' }))).toEqual({});
	});

	it('exige un administrateur et un mot de passe confirmé', () => {
		expect(validateUser(data()).username).toBe('App.WizardUsernameRequired');
		expect(validateUser(data({ username: 'root' })).username).toBe(
			'App.WizardUsernameRequired'
		);
		expect(validateUser(data({ username: 'thomas' })).password).toBe(
			'App.WizardPasswordRequired'
		);
		expect(
			validateUser(data({ username: 'thomas', password: 'secret', passwordConfirm: 'autre' }))
				.passwordConfirm
		).toBe('PasswordMatchError');
		expect(
			validateUser(data({ username: 'thomas', password: 'secret', passwordConfirm: 'secret' }))
		).toEqual({});
	});

	it('valide une nouvelle médiathèque (nom, chemin, type)', () => {
		expect(validateLibraryDraft({ name: '', path: '/media', collectionType: 'movies', metadataLanguage: '' }).name).toBe(
			'App.WizardLibraryNameRequired'
		);
		expect(
			validateLibraryDraft({ name: 'Films', path: '  ', collectionType: 'movies', metadataLanguage: '' }).path
		).toBe('App.WizardLibraryPathRequired');
		expect(
			validateLibraryDraft({ name: 'Films', path: '/media', collectionType: '', metadataLanguage: '' }).collectionType
		).toBe('App.WizardLibraryTypeRequired');
		expect(
			validateLibraryDraft({ name: 'Films', path: '/media', collectionType: 'movies', metadataLanguage: '' })
		).toEqual({});
	});

	it('exige la langue et le pays des métadonnées', () => {
		expect(
			validateSettings(data({ preferredMetadataLanguage: '', metadataCountryCode: 'BE' }))
				.preferredMetadataLanguage
		).toBe('App.WizardLanguageRequired');
		expect(
			validateSettings(data({ preferredMetadataLanguage: 'fr', metadataCountryCode: '' }))
				.metadataCountryCode
		).toBe('App.WizardCountryRequired');
		expect(
			validateSettings(
				data({ preferredMetadataLanguage: 'fr', metadataCountryCode: 'BE' })
			)
		).toEqual({});
	});
});

describe('assistant — garde des étapes obligatoires', () => {
	const completed = (...steps: WizardStepId[]): readonly WizardStepId[] => steps;

	it('bloque toute étape tant que le démarrage n’est pas validé', () => {
		const fresh = data();

		expect(canEnterStep('wizard-start', fresh, completed())).toBe(true);
		for (const step of WIZARD_STEPS.slice(1)) {
			expect(canEnterStep(step.id, fresh, completed())).toBe(false);
		}

		expect(redirectTarget('wizard-user', fresh, completed())).toBe('wizard-start');
		expect(redirectTarget('wizard-settings', fresh, completed())).toBe('wizard-start');
		expect(redirectTarget('wizard-finish', fresh, completed())).toBe('wizard-start');
	});

	it('bloque les étapes suivantes tant que l’administrateur n’est pas créé', () => {
		const started = data({ serverName: 'Maison' });

		expect(isStepComplete('wizard-start', started, completed())).toBe(true);
		expect(canEnterStep('wizard-user', started, completed())).toBe(true);
		expect(canEnterStep('wizard-library', started, completed())).toBe(false);
		expect(canEnterStep('wizard-finish', started, completed())).toBe(false);
		expect(redirectTarget('wizard-library', started, completed())).toBe('wizard-user');
	});

	it('laisse la médiathèque facultative mais exige les métadonnées avant l’accès distant', () => {
		const user = data({ serverName: 'Maison', username: 'thomas' });

		expect(canEnterStep('wizard-library', user, completed('wizard-start', 'wizard-user'))).toBe(
			true
		);
		expect(canEnterStep('wizard-settings', user, completed('wizard-start', 'wizard-user'))).toBe(
			true
		);

		const withoutMetadata = data({
			serverName: 'Maison',
			username: 'thomas',
			preferredMetadataLanguage: '',
			metadataCountryCode: ''
		});
		expect(
			canEnterStep('wizard-remoteaccess', withoutMetadata, completed('wizard-start', 'wizard-user'))
		).toBe(false);
		expect(
			redirectTarget(
				'wizard-remoteaccess',
				withoutMetadata,
				completed('wizard-start', 'wizard-user')
			)
		).toBe('wizard-settings');
	});

	it('exige l’accès distant avant l’écran final (état de session)', () => {
		const ready = data({
			serverName: 'Maison',
			username: 'thomas',
			preferredMetadataLanguage: 'fr',
			metadataCountryCode: 'BE'
		});
		const done = completed('wizard-start', 'wizard-user', 'wizard-settings');

		expect(canEnterStep('wizard-remoteaccess', ready, done)).toBe(true);
		expect(canEnterStep('wizard-finish', ready, done)).toBe(false);
		expect(redirectTarget('wizard-finish', ready, done)).toBe('wizard-remoteaccess');
		expect(canEnterStep('wizard-finish', ready, completed(...done, 'wizard-remoteaccess'))).toBe(
			true
		);
	});
});
