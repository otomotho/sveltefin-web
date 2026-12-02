// html-validate on the DOM **rendered** by Chromium, not on the Svelte source.
//
// Same configuration as tests/helpers/html.ts: the SvelteKit shell injects an
// inline `display: contents` div and empty indentation lines, which are
// framework serialization, not application markup.

import { HtmlValidate } from 'html-validate';

export function createValidator() {
	return new HtmlValidate({
		extends: ['html-validate:recommended'],
		rules: {
			'no-inline-style': 'off',
			'no-trailing-whitespace': 'off',
			'attribute-empty-style': 'off',
			// Svelte sérialise `disabled=""` pendant une soumission : c'est du HTML
			// valide (attribut booléen à valeur vide), seule la forme est stylistique.
			'attribute-boolean-style': 'off'
		}
	});
}

export function messagesOf(report) {
	return report.results.flatMap((result) =>
		result.messages.map(
			(message) => `${message.ruleId}: ${message.message} (${message.line}:${message.column})`
		)
	);
}
