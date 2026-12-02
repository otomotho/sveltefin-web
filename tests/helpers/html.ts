import { HtmlValidate, type Report } from 'html-validate';

export function createHtmlValidator(): HtmlValidate {
	return new HtmlValidate({
		extends: ['html-validate:recommended'],
		rules: {
			// SvelteKit injecte un <div style="display: contents"> dans la coquille du build.
			'no-inline-style': 'off'
		}
	});
}

export async function validateRenderedDocument(body: string): Promise<Report> {
	const validator = createHtmlValidator();
	const document = `<!doctype html>
<html lang="fr">
	<head>
		<meta charset="utf-8" />
		<title>Sveltefin — Squelette</title>
	</head>
	<body>${body}</body>
</html>`;

	return validator.validateString(document);
}

export function messagesOf(report: Report): string[] {
	return report.results.flatMap((result) =>
		result.messages.map((message) => `${message.ruleId}: ${message.message}`)
	);
}
