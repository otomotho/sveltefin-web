/**
 * Ordre et adressage des six étapes de `#/wizard`.
 *
 * L'ordre suit la navigation réelle de `jellyfin-web@6d967b1`
 * (`src/apps/wizard/controllers`) : `start` → `user` → `library` → `settings` →
 * `remoteaccess` → `finish`. Le manifeste de routes liste les étapes
 * indépendamment de leur enchaînement ; ce module est la seule source de
 * l'ordre.
 */

export type WizardStepId =
	| 'wizard-start'
	| 'wizard-user'
	| 'wizard-library'
	| 'wizard-settings'
	| 'wizard-remoteaccess'
	| 'wizard-finish';

export interface WizardStep {
	readonly id: WizardStepId;
	/** Segment d'URL, sans slash initial (`wizard/start`). */
	readonly path: string;
	readonly hash: string;
	/** Titre du manifeste, utilisé par la liste des étapes. */
	readonly labelKey: string;
	/**
	 * Une étape obligatoire doit être complétée avant les suivantes.
	 * La médiathèque et l'écran final restent facultatifs : la référence
	 * permet de terminer un assistant sans bibliothèque.
	 */
	readonly required: boolean;
}

export const WIZARD_STEPS: readonly WizardStep[] = [
	{
		id: 'wizard-start',
		path: 'wizard/start',
		hash: '#/wizard/start',
		labelKey: 'App.WizardStepStart',
		required: true
	},
	{
		id: 'wizard-user',
		path: 'wizard/user',
		hash: '#/wizard/user',
		labelKey: 'App.WizardStepUser',
		required: true
	},
	{
		id: 'wizard-library',
		path: 'wizard/library',
		hash: '#/wizard/library',
		labelKey: 'App.WizardStepLibrary',
		required: false
	},
	{
		id: 'wizard-settings',
		path: 'wizard/settings',
		hash: '#/wizard/settings',
		labelKey: 'App.WizardStepSettings',
		required: true
	},
	{
		id: 'wizard-remoteaccess',
		path: 'wizard/remoteaccess',
		hash: '#/wizard/remoteaccess',
		labelKey: 'App.WizardStepRemote',
		required: false
	},
	{
		id: 'wizard-finish',
		path: 'wizard/finish',
		hash: '#/wizard/finish',
		labelKey: 'App.WizardStepFinish',
		required: false
	}
] as const;

const STEP_BY_ID = new Map(WIZARD_STEPS.map((step) => [step.id, step]));
const STEP_INDEX = new Map(WIZARD_STEPS.map((step, index) => [step.id, index]));

export function wizardStep(id: WizardStepId): WizardStep {
	const step = STEP_BY_ID.get(id);
	if (!step) throw new TypeError(`Étape d'assistant inconnue : ${id}`);
	return step;
}

export function hashForStep(id: WizardStepId): string {
	return wizardStep(id).hash;
}

export function stepIndex(id: WizardStepId): number {
	return STEP_INDEX.get(id) ?? 0;
}

export function stepNumber(id: WizardStepId): number {
	return stepIndex(id) + 1;
}

export function nextStepId(id: WizardStepId): WizardStepId | null {
	return WIZARD_STEPS[stepIndex(id) + 1]?.id ?? null;
}

export function previousStepId(id: WizardStepId): WizardStepId | null {
	return WIZARD_STEPS[stepIndex(id) - 1]?.id ?? null;
}
