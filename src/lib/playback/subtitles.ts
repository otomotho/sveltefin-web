/**
 * Sous-titres : formats, parsing texte, choix de piste, apparence et URLs.
 *
 * Tout ce module est **pur** (aucun DOM, aucune requête) pour rester testable et
 * pour que le composant `SubtitleOverlay` ne garde que l'ordonnancement.
 *
 * Référence : `jellyfin-web@6d967b1`
 * - `src/plugins/htmlVideoPlayer/plugin.js` : `normalizeTrackEventText`,
 *   `getTextTrackUrl`, `renderTracksEvents`, `renderSsaAss` ;
 * - `src/components/subtitlesettings/subtitleappearancehelper.js` : tailles,
 *   ombres, positions ;
 * - `src/scripts/settings/userSettings.js` : `localplayersubtitleappearance3`.
 *
 * Deux écarts assumés sont documentés dans `docs/adr/0009-sous-titres-libass-wasm.md` :
 * le texte est rendu dans un élément custom (comme la référence sur Firefox/Safari)
 * et le décalage est persisté par utilisateur, ce que la référence ne fait pas.
 */
import type { MediaStream } from '../api/index.js';
import {
	DEFAULT_SUBTITLE_APPEARANCE,
	SUBTITLE_TEXT_SIZES,
	type SubtitleAppearance
} from '../prefs/index.js';

export type SubtitleFormat = 'srt' | 'vtt' | 'ass' | 'ssa' | 'pgs' | 'dvdsub' | 'vobsub' | 'unknown';

export type SubtitleRenderKind = 'text' | 'ass' | 'bitmap' | 'burn-in' | 'none';

export interface SubtitleCue {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

export interface SubtitleSelectionOptions {
	/** `SubtitleMode` de l'utilisateur (`None`, `OnlyForced`, `Always`, `Smart`, `Default`). */
	readonly mode?: string | null;
	/** `SubtitleLanguagePreference` (ISO 639-1 ou 639-2, éventuellement une liste). */
	readonly languagePreference?: string | null;
	/** Langue de la piste audio par défaut, pour le mode `Smart`. */
	readonly audioLanguage?: string | null;
	/** `DefaultSubtitleStreamIndex` renvoyé par le serveur. */
	readonly serverDefaultIndex?: number | null;
}

export interface ResolveSubtitleUrlOptions {
	readonly deliveryUrl?: string | null;
	readonly baseUrl: string;
	readonly accessToken?: string | null;
	readonly itemId?: string | null;
	readonly mediaSourceId?: string | null;
	readonly index?: number | null;
	/** Extension demandée pour la conversion serveur (`vtt`, `ass`, `srt`). */
	readonly extension?: string | null;
}

export interface SubtitleAppearanceStyles {
	/** Position verticale du conteneur (bas ou haut). */
	readonly container: { readonly bottom: string; readonly top: string };
	/** Styles du texte, dans les noms CSS consommés par la référence. */
	readonly text: Readonly<Record<string, string>>;
}

export const ASS_SUBTITLE_CODECS: readonly SubtitleFormat[] = ['ass', 'ssa'];
export const BITMAP_SUBTITLE_CODECS: readonly SubtitleFormat[] = ['pgs', 'dvdsub', 'vobsub'];
export const TEXT_SUBTITLE_CODECS: readonly SubtitleFormat[] = ['srt', 'vtt'];

export const SUBTITLE_MAX_OFFSET_SECONDS = 60;
export const SUBTITLE_OFFSET_STEP_SECONDS = 0.5;

const TICKS_PER_SECOND = 10_000_000;
const SUBTITLE_LINE_HEIGHT = 1.35;

const ISO_639_3_TO_1: Readonly<Record<string, string>> = {
	afr: 'af',
	alb: 'sq',
	sqi: 'sq',
	ara: 'ar',
	arm: 'hy',
	hye: 'hy',
	aze: 'az',
	baq: 'eu',
	eus: 'eu',
	bel: 'be',
	ben: 'bn',
	bos: 'bs',
	bul: 'bg',
	bur: 'my',
	mya: 'my',
	cat: 'ca',
	chi: 'zh',
	zho: 'zh',
	hrv: 'hr',
	cze: 'cs',
	ces: 'cs',
	dan: 'da',
	dut: 'nl',
	nld: 'nl',
	eng: 'en',
	est: 'et',
	fin: 'fi',
	fre: 'fr',
	fra: 'fr',
	geo: 'ka',
	kat: 'ka',
	ger: 'de',
	deu: 'de',
	gre: 'el',
	ell: 'el',
	guj: 'gu',
	heb: 'he',
	hin: 'hi',
	hun: 'hu',
	ice: 'is',
	isl: 'is',
	ind: 'id',
	ita: 'it',
	jpn: 'ja',
	kan: 'kn',
	kaz: 'kk',
	khm: 'km',
	kor: 'ko',
	lao: 'lo',
	lat: 'la',
	lav: 'lv',
	lit: 'lt',
	mac: 'mk',
	mkd: 'mk',
	mal: 'ml',
	mar: 'mr',
	may: 'ms',
	msa: 'ms',
	mon: 'mn',
	nor: 'no',
	pan: 'pa',
	per: 'fa',
	fas: 'fa',
	pol: 'pl',
	por: 'pt',
	rum: 'ro',
	ron: 'ro',
	rus: 'ru',
	scc: 'sr',
	srp: 'sr',
	sin: 'si',
	slo: 'sk',
	slk: 'sk',
	slv: 'sl',
	spa: 'es',
	swe: 'sv',
	tam: 'ta',
	tel: 'te',
	tha: 'th',
	tib: 'bo',
	bod: 'bo',
	tur: 'tr',
	ukr: 'uk',
	urd: 'ur',
	vie: 'vi',
	wel: 'cy',
	cym: 'cy'
};

function stripBom(content: string): string {
	return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

/** Ticks Jellyfin → secondes (le `TrackEvents` de la référence est en ticks). */
export function ticksToSubtitleSeconds(ticks: number | null | undefined): number {
	if (ticks == null || !Number.isFinite(ticks)) return 0;
	return ticks / TICKS_PER_SECOND;
}

function decodeEntities(text: string): string {
	return text
		.replace(/&nbsp;/gi, ' ')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#0*39;/g, "'")
		.replace(/&amp;/gi, '&')
		.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
			String.fromCodePoint(Number.parseInt(hex, 16))
		)
		.replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)));
}

/**
 * Normalise le texte affiché : sauts de ligne ASS (`\N`), balises d'override
 * `{…}`, HTML résiduel et entités. Même intention que `normalizeTrackEventText`
 * de la référence, sans conserver le HTML (rendu `textContent`).
 */
export function normalizeSubtitleText(raw: string): string {
	const text = raw
		.replace(/\r\n?/g, '\n')
		.replace(/\\N/gi, '\n')
		.replace(/\{\\[^}]*\}/g, '')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]*>/g, '');

	return decodeEntities(text).replace(/\n{3,}/g, '\n\n').trim();
}

function parseTimestamp(raw: string): number | null {
	const match = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/.exec(raw.trim());
	if (!match) return null;

	const [, hours, minutes, seconds, fraction] = match;
	const h = hours ? Number.parseInt(hours, 10) : 0;
	const m = Number.parseInt(minutes ?? '', 10);
	const s = Number.parseInt(seconds ?? '', 10);
	if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
	if (m > 59 || s > 59) return null;

	const milliseconds = Number.parseInt((fraction ?? '').padEnd(3, '0'), 10);
	if (!Number.isFinite(milliseconds)) return null;

	return h * 3600 + m * 60 + s + milliseconds / 1000;
}

const TIMING_LINE = /^\s*([0-9:.,]+)\s*-->\s*([0-9:.,]+)(?:\s+.*)?$/;

function parseCueBlocks(content: string, format: 'srt' | 'vtt'): SubtitleCue[] {
	const lines = stripBom(content).split(/\r\n|\r|\n/);
	const cues: SubtitleCue[] = [];
	let index = 0;

	// En VTT, l'en-tête `WEBVTT` et ses métadonnées ne sont pas des cues.
	if (format === 'vtt' && lines[0]?.trim().startsWith('WEBVTT')) index = 1;

	while (index < lines.length) {
		while (index < lines.length && (lines[index] ?? '').trim() === '') index += 1;
		if (index >= lines.length) break;

		const line = lines[index] ?? '';
		const trimmed = line.trim();

		if (format === 'vtt' && /^(NOTE|STYLE|REGION)\b/.test(trimmed)) {
			while (index < lines.length && (lines[index] ?? '').trim() !== '') index += 1;
			continue;
		}

		let timing = TIMING_LINE.exec(line);
		if (!timing && index + 1 < lines.length) {
			// Identifiant de cue (numéro SRT ou nom VTT), puis la ligne de timing.
			timing = TIMING_LINE.exec(lines[index + 1] ?? '');
			if (timing) index += 1;
		}

		if (!timing) {
			// Bloc inconnu : on saute jusqu'à la prochaine ligne vide.
			while (index < lines.length && (lines[index] ?? '').trim() !== '') index += 1;
			continue;
		}

		const start = parseTimestamp(timing[1] ?? '');
		const end = parseTimestamp(timing[2] ?? '');
		index += 1;

		const textLines: string[] = [];
		while (index < lines.length && (lines[index] ?? '').trim() !== '') {
			textLines.push(lines[index] ?? '');
			index += 1;
		}

		if (start === null || end === null || end <= start) continue;

		const text = normalizeSubtitleText(textLines.join('\n'));
		if (text) cues.push({ start, end, text });
	}

	return cues.sort((a, b) => a.start - b.start);
}

/** Parse un SRT ou un VTT. Tout bloc malformé est ignoré, jamais levé. */
export function parseSubtitleCues(content: string, format: 'srt' | 'vtt'): SubtitleCue[] {
	if (!content.trim()) return [];
	const detected =
		format === 'srt' && /^WEBVTT\b/i.test(stripBom(content)) ? 'vtt' : format;
	return parseCueBlocks(content, detected);
}

function splitAssFields(line: string, count: number): string[] {
	const values: string[] = [];
	let rest = line;

	for (let field = 0; field < count - 1; field += 1) {
		const separator = rest.indexOf(',');
		if (separator < 0) break;
		values.push(rest.slice(0, separator));
		rest = rest.slice(separator + 1);
	}

	values.push(rest);
	return values;
}

/**
 * Convertit les dialogues ASS/SSA en cues texte. Sert de repli quand libass
 * n'est pas disponible : on perd le style, jamais la lecture.
 */
export function parseAssCues(content: string): SubtitleCue[] {
	const lines = stripBom(content).split(/\r\n|\r|\n/);
	const cues: SubtitleCue[] = [];
	let inEvents = false;
	let columns: string[] = [];

	for (const line of lines) {
		const trimmed = line.trim();
		if (/^\[Events\]$/i.test(trimmed)) {
			inEvents = true;
			continue;
		}
		if (/^\[.+\]$/.test(trimmed)) {
			inEvents = false;
			continue;
		}
		if (!inEvents) continue;

		if (/^Format:/i.test(trimmed)) {
			columns = trimmed
				.slice(trimmed.indexOf(':') + 1)
				.split(',')
				.map((name) => name.trim().toLowerCase());
			continue;
		}

		if (!/^Dialogue:/i.test(trimmed)) continue;
		if (columns.length === 0) continue;

		const values = splitAssFields(trimmed.slice(trimmed.indexOf(':') + 1).trim(), columns.length);
		if (values.length !== columns.length) continue;

		const field = (name: string): string => {
			const position = columns.indexOf(name);
			return position >= 0 ? (values[position] ?? '') : '';
		};

		const start = parseTimestamp(field('start'));
		const end = parseTimestamp(field('end'));
		if (start === null || end === null || end <= start) continue;

		const text = normalizeSubtitleText(field('text'));
		if (text) cues.push({ start, end, text });
	}

	return cues.sort((a, b) => a.start - b.start);
}

/** Cue affiché à `seconds` avec le décalage demandé (temps vidéo + offset). */
export function activeSubtitleCue(
	cues: readonly SubtitleCue[],
	seconds: number,
	offsetSeconds = 0
): SubtitleCue | null {
	if (!Number.isFinite(seconds)) return null;
	const time = seconds + (Number.isFinite(offsetSeconds) ? offsetSeconds : 0);

	for (const cue of cues) {
		if (cue.start <= time && time <= cue.end) return cue;
	}

	return null;
}

export function subtitleFormatForStream(
	stream: Pick<MediaStream, 'Codec' | 'IsTextSubtitleStream'>
): SubtitleFormat {
	const codec = (stream.Codec ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

	switch (codec) {
		case 'srt':
		case 'subrip':
		case 'text':
		case 'movtext':
			return 'srt';
		case 'vtt':
		case 'webvtt':
			return 'vtt';
		case 'ass':
			return 'ass';
		case 'ssa':
			return 'ssa';
		case 'pgs':
		case 'pgssub':
			return 'pgs';
		case 'dvdsub':
		case 'dvdsubtitle':
			return 'dvdsub';
		case 'vobsub':
			return 'vobsub';
		default:
			return stream.IsTextSubtitleStream ? 'srt' : 'unknown';
	}
}

export function isAssSubtitleStream(
	stream: Pick<MediaStream, 'Codec' | 'IsTextSubtitleStream'>
): boolean {
	return ASS_SUBTITLE_CODECS.includes(subtitleFormatForStream(stream));
}

export function isBitmapSubtitleStream(
	stream: Pick<MediaStream, 'Codec' | 'IsTextSubtitleStream'>
): boolean {
	return BITMAP_SUBTITLE_CODECS.includes(subtitleFormatForStream(stream));
}

/**
 * Décide qui rend la piste :
 * - `text` : notre overlay (SRT/VTT) ;
 * - `ass` : libass-wasm ;
 * - `bitmap` : image (PGS via libbitsub dans SubtitleOverlay, autres formats
 *   sans rendu JS) ;
 * - `burn-in` : le serveur incruste déjà (`DeliveryMethod === 'Encode'`) ;
 * - `none` : rien d'exploitable.
 */
export function resolveSubtitleRenderKind(
	stream: Pick<MediaStream, 'Codec' | 'IsTextSubtitleStream' | 'DeliveryMethod'>
): SubtitleRenderKind {
	if (stream.DeliveryMethod === 'Encode') return 'burn-in';

	const format = subtitleFormatForStream(stream);
	if (BITMAP_SUBTITLE_CODECS.includes(format)) return 'bitmap';
	if (ASS_SUBTITLE_CODECS.includes(format)) return 'ass';
	if (TEXT_SUBTITLE_CODECS.includes(format)) return 'text';
	return 'none';
}

function isAbsoluteUrl(url: string): boolean {
	return /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
}

function replaceExtension(pathname: string, extension: string): string {
	const normalized = extension.replace(/^\./, '');
	if (!/\/[^/]*\.[a-z0-9]+$/i.test(pathname)) return pathname;
	return pathname.replace(/\.[a-z0-9]+$/i, `.${normalized}`);
}

/**
 * Résout le `DeliveryUrl` de la référence :
 * - une URL absolue (sous-titre externe) n'est jamais modifiée et ne reçoit
 *   jamais le jeton du serveur ;
 * - un chemin relatif est résolu contre `baseUrl`, converti à l'extension
 *   demandée (le serveur expose `Stream.vtt`/`Stream.ass` pour le texte) et le
 *   jeton est ajouté seulement s'il n'est pas déjà dans la query.
 */
export function resolveSubtitleUrl(options: ResolveSubtitleUrlOptions): string | null {
	const deliveryUrl = options.deliveryUrl?.trim() || null;
	if (deliveryUrl && isAbsoluteUrl(deliveryUrl)) return deliveryUrl;

	const fallback =
		options.itemId && options.mediaSourceId && options.index != null
			? `/Videos/${options.itemId}/${options.mediaSourceId}/Subtitles/${options.index}/Stream.${options.extension ?? 'vtt'}`
			: null;
	const path = deliveryUrl ?? fallback;
	if (!path) return null;

	const [pathname, query = ''] = path.split('?', 2);
	const target = options.extension
		? `${replaceExtension(pathname ?? path, options.extension)}${query ? `?${query}` : ''}`
		: path;

	const base = options.baseUrl.replace(/\/+$/, '');
	const absolute = target.startsWith('/') ? `${base}${target}` : `${base}/${target}`;

	let parsed: URL;
	try {
		parsed = new URL(absolute);
	} catch {
		return absolute;
	}

	const token = options.accessToken?.trim();
	if (token && !parsed.searchParams.has('api_key') && !parsed.searchParams.has('ApiKey')) {
		parsed.searchParams.set('ApiKey', token);
	}

	return parsed.toString();
}

/**
 * Code langue ISO 639-1/639-2 (ou BCP 47) normalisé, partagé avec le service
 * de pistes (#35) pour que l'audio et les sous-titres comparent les mêmes
 * codes.
 */
export function normalizeLanguage(code: string): string {
	const normalized = code.trim().toLowerCase().replace(/_/g, '-');
	const primary = normalized.split('-')[0] ?? normalized;
	return ISO_639_3_TO_1[primary] ?? primary;
}

/** Liste de langues préférées (`fr,en` ou `fr|en`) normalisée. */
export function parseLanguagePreferences(preference: string | null | undefined): string[] {
	if (!preference) return [];
	return preference
		.split(/[,|;\s]+/)
		.map((entry) => normalizeLanguage(entry))
		.filter((entry) => entry.length > 0 && entry !== 'und');
}

function streamLanguage(stream: MediaStream): string {
	return normalizeLanguage(stream.Language ?? 'und');
}

function languageMatches(stream: MediaStream, preferences: readonly string[]): boolean {
	if (preferences.length === 0) return false;
	const language = streamLanguage(stream);
	if (language === 'und') return false;
	return preferences.some((preference) => preference === language);
}

function readableTracks(streams: readonly MediaStream[]): MediaStream[] {
	return streams.filter(
		(stream) => stream.Type === 'Subtitle' && stream.DeliveryMethod !== 'Encode'
	);
}

function preferredTrack(
	candidates: readonly MediaStream[],
	preferences: readonly string[],
	options: { readonly forcedOnly?: boolean } = {}
): MediaStream | null {
	const pool = options.forcedOnly ? candidates.filter((stream) => stream.IsForced) : candidates;

	if (preferences.length > 0) {
		const matching = pool.filter((stream) => languageMatches(stream, preferences));
		if (matching.length > 0) return matching[0] ?? null;
		if (options.forcedOnly) return null;
	}

	return pool.find((stream) => !stream.IsForced) ?? pool[0] ?? null;
}

/**
 * Choisit l'index à envoyer dans `SubtitleStreamIndex` selon `SubtitleMode` et
 * `SubtitleLanguagePreference`. Rend `-1` pour désactiver explicitement et
 * `null` pour laisser le serveur décider.
 */
export function selectSubtitleIndex(
	streams: readonly MediaStream[],
	options: SubtitleSelectionOptions = {}
): number | null {
	const tracks = readableTracks(streams);
	const mode = options.mode ?? '';
	const preferences = parseLanguagePreferences(options.languagePreference);
	const serverDefault =
		typeof options.serverDefaultIndex === 'number' ? options.serverDefaultIndex : null;

	if (mode === 'None') return -1;
	if (tracks.length === 0) return mode === 'OnlyForced' ? -1 : null;

	switch (mode) {
		case 'OnlyForced': {
			const forced = preferredTrack(tracks, preferences, { forcedOnly: true });
			return forced?.Index ?? -1;
		}
		case 'Always': {
			const chosen = preferredTrack(tracks, preferences);
			return chosen?.Index ?? -1;
		}
		case 'Smart': {
			if (preferences.length === 0) return serverDefault;
			const audio = options.audioLanguage ? normalizeLanguage(options.audioLanguage) : null;
			if (audio && preferences.includes(audio)) return -1;
			const chosen = preferredTrack(tracks, preferences);
			return chosen?.Index ?? -1;
		}
		case 'Default':
		case '':
		default:
			if (serverDefault !== null) return serverDefault;
			if (preferences.length > 0) {
				const chosen = preferredTrack(tracks, preferences);
				if (chosen?.Index != null) return chosen.Index;
			}
			return null;
	}
}

function fontSizeFor(size: string): string {
	switch (size) {
		case 'smaller':
			return '.8em';
		case 'small':
			return 'inherit';
		case 'large':
			return '1.72em';
		case 'larger':
			return '2em';
		case 'extralarge':
			return '2.2em';
		default:
			return '1.36em';
	}
}

function fontFamilyFor(font: string): { family: string; variant: string } {
	switch (font) {
		case 'typewriter':
			return { family: '"Courier New",monospace', variant: 'none' };
		case 'print':
			return { family: 'Georgia,Times New Roman,Arial,Helvetica,serif', variant: 'none' };
		case 'console':
			return { family: 'Consolas,Lucida Console,Menlo,Monaco,monospace', variant: 'none' };
		case 'cursive':
			return {
				family:
					'Lucida Handwriting,Brush Script MT,Segoe Script,cursive,Quintessential,system-ui,-apple-system,BlinkMacSystemFont,sans-serif',
				variant: 'none'
			};
		case 'casual':
			return {
				family:
					'Gabriola,Segoe Print,Comic Sans MS,Chalkboard,Short Stack,system-ui,-apple-system,BlinkMacSystemFont,sans-serif',
				variant: 'none'
			};
		case 'smallcaps':
			return {
				family:
					'Copperplate Gothic,Copperplate Gothic Bold,Copperplate,system-ui,-apple-system,BlinkMacSystemFont,sans-serif',
				variant: 'small-caps'
			};
		default:
			return {
				family:
					'-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif,Apple Color Emoji,Segoe UI Emoji,Segoe UI Symbol',
				variant: 'none'
			};
	}
}

function textShadowFor(style: string): string {
	switch (style) {
		case 'raised':
			return '-0.04em -0.04em white, 0px -0.04em white, -0.04em 0px white, 0.04em 0.04em black, 0px 0.04em black, 0.04em 0px black';
		case 'depressed':
			return '0.04em 0.04em white, 0px 0.04em white, 0.04em 0px white, -0.04em -0.04em black, 0px -0.04em black, -0.04em 0px black';
		case 'uniform':
			return 'black 0px 0.03em, black 0px -0.03em, black 0px 0.05em, black 0px -0.05em, black 0.03em 0px, black -0.03em 0px, black 0.03em 0.03em, black -0.03em 0.03em, black 0.03em -0.03em, black -0.03em -0.03em, black 0.03em 0.05em, black -0.03em 0.05em, black 0.03em -0.05em, black -0.03em -0.05em, black 0.05em 0px, black -0.05em 0px, black 0.05em 0.03em, black -0.05em 0.03em, black 0.05em -0.03em, black -0.05em -0.03em';
		case 'none':
			return 'none';
		case 'dropshadow':
		default:
			return 'black 0px 0px 7px';
	}
}

/**
 * Traduit `SubtitleAppearance` en styles CSS. Les valeurs (couleur, fond,
 * ombre) appartiennent aux préférences de l'utilisateur, pas aux tokens de
 * thème : elles sont recopiées telles quelles, comme la référence.
 */
export function subtitleAppearanceStyles(
	appearance: SubtitleAppearance = DEFAULT_SUBTITLE_APPEARANCE
): SubtitleAppearanceStyles {
	const font = fontFamilyFor(appearance.font);
	const rawPosition = Number(appearance.verticalPosition);
	const position = Number.isFinite(rawPosition) ? rawPosition : -3;
	const margin = Math.abs(position + 1) * SUBTITLE_LINE_HEIGHT;
	const em = (value: number): string => `${Math.round(value * 100) / 100}em`;

	return {
		container:
			position < 0
				? { bottom: em(margin), top: '' }
				: { top: em(position * SUBTITLE_LINE_HEIGHT), bottom: '' },
		text: {
			'font-size': fontSizeFor(appearance.textSize),
			'font-weight': appearance.textWeight === 'bold' ? 'bold' : 'normal',
			'text-shadow': textShadowFor(appearance.dropShadow),
			'background-color': appearance.textBackground || 'transparent',
			color: appearance.textColor || DEFAULT_SUBTITLE_APPEARANCE.textColor,
			'font-family': font.family,
			'font-variant': font.variant
		}
	};
}

/** Borne un décalage à ±60 s et l'arrondit à 0,1 s. */
export function clampSubtitleOffset(value: number): number {
	if (!Number.isFinite(value)) return 0;
	const bounded = Math.min(SUBTITLE_MAX_OFFSET_SECONDS, Math.max(-SUBTITLE_MAX_OFFSET_SECONDS, value));
	return Math.round(bounded * 10) / 10;
}

/** Applique un pas de 0,5 s sans dérive flottante. */
export function adjustSubtitleOffset(current: number, delta: number): number {
	return clampSubtitleOffset((Number.isFinite(current) ? current : 0) + delta);
}

/** Taille suivante/précédente dans l'ordre de la référence. */
export function nextSubtitleTextSize(current: string, direction: -1 | 1): string {
	const currentIndex = SUBTITLE_TEXT_SIZES.indexOf(current as (typeof SUBTITLE_TEXT_SIZES)[number]);
	const baseIndex = currentIndex >= 0 ? currentIndex : SUBTITLE_TEXT_SIZES.indexOf('');
	const nextIndex = Math.min(
		SUBTITLE_TEXT_SIZES.length - 1,
		Math.max(0, baseIndex + direction)
	);
	return SUBTITLE_TEXT_SIZES[nextIndex] ?? '';
}

/** Libellé lisible d'une piste, utile au menu de sélection. */
export function subtitleTrackLabel(stream: MediaStream): string {
	if (stream.DisplayTitle) return stream.DisplayTitle;
	const language = (stream.Language ?? 'und').toUpperCase();
	return stream.IsForced ? `${language} (forcé)` : language;
}
