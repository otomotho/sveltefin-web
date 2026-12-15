/**
 * Document HTML injecté dans l'iframe du lecteur.
 *
 * Le corps du chapitre est déjà expurgé par `EpubBook` ; ce module ajoute la
 * feuille de style du livre et la mise en page paginée. La CSP coupe le réseau
 * et tout script, même si un élément hostile passait le filtre : le livre ne
 * peut ni appeler le serveur, ni remonter vers l'application.
 */
export interface ChapterDocumentOptions {
	readonly title: string;
	readonly language: string | null;
	readonly direction: 'ltr' | 'rtl';
	readonly html: string;
	readonly css: string;
	readonly background: string;
	readonly color: string;
	readonly colorScheme: 'light' | 'dark';
	readonly fontSize: number;
}

const CONTENT_SECURITY_POLICY = [
	"default-src 'none'",
	"img-src blob: data:",
	"style-src 'unsafe-inline'",
	"font-src data: blob:"
].join('; ');

function escapeText(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

/**
 * Une feuille de style ne doit jamais pouvoir fermer sa balise `<style>` ni en
 * rouvrir un `<script>`, même par chevauchement : on retire jusqu'à point fixe.
 */
function safeCss(css: string): string {
	let current = css;
	for (;;) {
		const next = current.replace(/<\/style/gi, '').replace(/<script/gi, '');
		if (next === current) return current;
		current = next;
	}
}

export function buildChapterDocument(options: ChapterDocumentOptions): string {
	const language = options.language ? ` lang="${escapeText(options.language)}"` : '';
	const direction = options.direction === 'rtl' ? ' dir="rtl"' : '';

	return `<!DOCTYPE html>
<html${language}${direction}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<title>${escapeText(options.title)}</title>
<style>
:root {
	--reader-bg: ${options.background};
	--reader-color: ${options.color};
	--reader-font-size: ${options.fontSize}px;
	--reader-pad: 16px;
	color-scheme: ${options.colorScheme};
}

html, body {
	margin: 0;
	padding: 0;
	height: 100%;
	background: var(--reader-bg);
	color: var(--reader-color);
}

html {
	overflow-x: auto;
	overflow-y: hidden;
	scrollbar-width: none;
}

html::-webkit-scrollbar {
	display: none;
}

body {
	font-family: Georgia, 'Iowan Old Style', 'Palatino Linotype', serif;
	font-size: var(--reader-font-size);
	line-height: 1.55;
	-webkit-text-size-adjust: 100%;
}

#reader-content {
	height: 100%;
	column-width: 100vw;
	column-gap: 0;
	column-fill: auto;
}

/*
 * Largeur de lecture exprimée en rem, pas en ch : ch dépend de la police de
 * l'élément, donc un titre en 1,6em obtenait une mesure plus large que le corps
 * et partait collé au bord. rem garde titres et paragraphes dans la même
 * colonne, à toutes les tailles de police.
 */
#reader-content > * {
	box-sizing: border-box;
	max-width: min(48rem, 100%);
	margin-right: auto;
	margin-left: auto;
	padding-right: var(--reader-pad);
	padding-left: var(--reader-pad);
}

#reader-content p,
#reader-content li {
	font-size: var(--reader-font-size) !important;
}

#reader-content img,
#reader-content svg,
#reader-content table,
#reader-content pre {
	max-width: 100%;
	height: auto;
}

#reader-content a {
	color: inherit;
	text-decoration: underline;
}

#reader-content h1,
#reader-content h2,
#reader-content h3 {
	line-height: 1.2;
	break-after: avoid;
}

@media (min-width: 640px) {
	:root { --reader-pad: 32px; }
}

${safeCss(options.css)}
</style>
</head>
<body>
<main id="reader-content">${options.html}</main>
</body>
</html>`;
}

export interface ComicPageDocumentOptions {
	readonly title: string;
	readonly direction: 'ltr' | 'rtl';
	readonly background: string;
	readonly color: string;
	readonly colorScheme: 'light' | 'dark';
	/** URL `blob:` de la page, créée par `CbzBook`. */
	readonly imageUrl: string;
	readonly imageAlt: string;
}

/**
 * Document d'une page de comics, dans la même iframe isolée que l'EPUB :
 * `sandbox="allow-same-origin"` sans `allow-scripts`, CSP `default-src 'none'`.
 * L'image est un `blob:` local ; le parent ne fait que fixer sa largeur pour le
 * zoom, jamais de HTML injecté depuis l'archive.
 */
export function buildComicPageDocument(options: ComicPageDocumentOptions): string {
	const direction = options.direction === 'rtl' ? ' dir="rtl"' : '';

	return `<!DOCTYPE html>
<html${direction}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<title>${escapeText(options.title)}</title>
<style>
:root {
	--reader-bg: ${options.background};
	--reader-color: ${options.color};
	color-scheme: ${options.colorScheme};
}

html, body {
	margin: 0;
	padding: 0;
	min-height: 100%;
	background: var(--reader-bg);
	color: var(--reader-color);
}

body {
	overflow: auto;
}

#comic-viewport {
	display: flex;
	align-items: center;
	justify-content: center;
	width: max-content;
	min-width: 100%;
	min-height: 100vh;
	padding: 16px;
	box-sizing: border-box;
}

#comic-page {
	display: block;
	flex: none;
	max-width: none;
	max-height: none;
	box-shadow: 0 6px 24px color-mix(in srgb, var(--reader-color) 35%, transparent);
	user-select: none;
	-webkit-user-drag: none;
}
</style>
</head>
<body>
<div id="comic-viewport">
<img id="comic-page" src="${escapeText(options.imageUrl)}" alt="${escapeText(options.imageAlt)}">
</div>
</body>
</html>`;
}
