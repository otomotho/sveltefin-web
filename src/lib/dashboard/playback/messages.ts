/**
 * Messages des validations locales des réglages de lecture (#68).
 *
 * Le modèle ne connaît que des codes (`required`, `number`, `range`) ; ce
 * module les traduit avec les bornes de la règle, pour que chaque écran affiche
 * le même texte sans le dupliquer.
 */
import type { NumberIssue, NumberIssueCode, NumberRule } from './settings.js';

export type Translate = (key: string, params?: readonly (string | number)[]) => string;

export function numberIssueMessage(code: NumberIssueCode, rule: NumberRule, t: Translate): string {
	switch (code) {
		case 'required':
			return t('App.PlaybackRequired');
		case 'number':
			return rule.integer ? t('App.PlaybackInteger') : t('App.PlaybackNumber');
		case 'range':
			return rule.max === undefined
				? t('App.PlaybackMin', [rule.min])
				: t('App.PlaybackRange', [rule.min, rule.max]);
	}
}

export function numberIssueFor<F extends string>(
	issue: NumberIssue<F> | undefined,
	rule: NumberRule,
	t: Translate
): string | undefined {
	return issue ? numberIssueMessage(issue.code, rule, t) : undefined;
}
