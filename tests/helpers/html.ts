import { HtmlValidate, type Report } from 'html-validate';

export function createHtmlValidator(options: { frameworkShell?: boolean } = {}): HtmlValidate {
	return new HtmlValidate({
		extends: ['html-validate:recommended'],
		rules: {
			// SvelteKit injecte un <div style="display: contents"> dans la coquille du build.
			'no-inline-style': 'off',
			// Svelte et la sérialisation DOM conservent des lignes d'indentation vides ;
			// elles ne jugent pas le markup de l'application.
			'no-trailing-whitespace': 'off',
			// Svelte sérialise les attributs booléens en `disabled=""`, forme autorisée
			// par HTML5 : la règle « omit » ne juge pas le composant.
			'attribute-boolean-style': 'off',
			// La coquille SvelteKit ajoute crossorigin="".
			...(options.frameworkShell ? { 'attribute-empty-style': 'off' } : {})
		}
	});
}

export async function validateRenderedDocument(body: string): Promise<Report> {
	const validator = createHtmlValidator();
	const document = `<!DOCTYPE html>
<html lang="fr">
	<head>
		<meta charset="utf-8">
		<title>Sveltefin — Squelette</title>
	</head>
	<body>${body}</body>
</html>`;

	return validator.validateString(document);
}

export function messagesOf(report: Report): string[] {
	return report.results.flatMap((result) =>
		result.messages.map(
			(message) => `${message.ruleId}: ${message.message} (${message.line}:${message.column})`
		)
	);
}
