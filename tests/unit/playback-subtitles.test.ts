import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { MediaStream } from '../../src/lib/api/index.js';
import { createPrefsStore, prefs, type SubtitleAppearance } from '../../src/lib/prefs/index.js';
import { memoryStorage } from '../helpers/memory-storage';
import {
	activeSubtitleCue,
	adjustSubtitleOffset,
	clampSubtitleOffset,
	isAssSubtitleStream,
	isBitmapSubtitleStream,
	nextSubtitleTextSize,
	normalizeSubtitleText,
	parseAssCues,
	parseSubtitleCues,
	resolveSubtitleRenderKind,
	resolveSubtitleUrl,
	selectSubtitleIndex,
	subtitleAppearanceStyles,
	subtitleFormatForStream
} from '../../src/lib/playback/subtitles.js';

import { DEFAULT_SUBTITLE_APPEARANCE } from '../../src/lib/prefs/index.js';

const FIXTURES = new URL('../fixtures/subtitles/', import.meta.url);

function fixture(name: string): string {
	return readFileSync(fileURLToPath(new URL(name, FIXTURES)), 'utf8');
}

function track(overrides: Partial<MediaStream> = {}): MediaStream {
	return {
		Type: 'Subtitle',
		Index: 2,
		Codec: 'subrip',
		Language: 'fre',
		DisplayTitle: 'French - SUBRIP',
		IsForced: false,
		IsDefault: true,
		IsTextSubtitleStream: true,
		DeliveryMethod: 'External',
		DeliveryUrl: '/Videos/movie-1/ms-1/Subtitles/2/Stream.vtt',
		...overrides
	} as MediaStream;
}

describe('normalisation du texte des sous-titres', () => {
	it('retire les balises ASS, convertit les sauts de ligne et décode les entités', () => {
		expect(normalizeSubtitleText('{\\an8}Bienvenue à {\\i1}Harbor Lights{\\i0}')).toBe(
			'Bienvenue à Harbor Lights'
		);
		expect(normalizeSubtitleText('Ligne deux\\Ndeuxième ligne.')).toBe(
			'Ligne deux\ndeuxième ligne.'
		);
		expect(normalizeSubtitleText('<i>Rouge</i> &amp; noir')).toBe('Rouge & noir');
		expect(normalizeSubtitleText('Été\r\nterminé')).toBe('Été\nterminé');
	});

	it('ne touche pas aux barres obliques inverses qui ne sont pas des balises', () => {
		expect(normalizeSubtitleText('C:\\Users\\thomo')).toBe('C:\\Users\\thomo');
	});
});

describe('format des pistes de sous-titres', () => {
	it('reconnaît les formats texte de la référence', () => {
		expect(subtitleFormatForStream(track({ Codec: 'subrip' }))).toBe('srt');
		expect(subtitleFormatForStream(track({ Codec: 'srt' }))).toBe('srt');
		expect(subtitleFormatForStream(track({ Codec: 'webvtt' }))).toBe('vtt');
		expect(subtitleFormatForStream(track({ Codec: 'vtt' }))).toBe('vtt');
		expect(subtitleFormatForStream(track({ Codec: 'ass' }))).toBe('ass');
		expect(subtitleFormatForStream(track({ Codec: 'ssa' }))).toBe('ssa');
	});

	it('reconnaît les formats image que le navigateur ne rend pas', () => {
		expect(subtitleFormatForStream(track({ Codec: 'pgssub' }))).toBe('pgs');
		expect(subtitleFormatForStream(track({ Codec: 'dvdsub' }))).toBe('dvdsub');
		expect(subtitleFormatForStream(track({ Codec: 'vobsub' }))).toBe('vobsub');
		expect(isBitmapSubtitleStream(track({ Codec: 'pgssub' }))).toBe(true);
		expect(isAssSubtitleStream(track({ Codec: 'ass' }))).toBe(true);
	});

	it('déduit le texte du drapeau IsTextSubtitleStream quand le codec est inconnu', () => {
		expect(subtitleFormatForStream(track({ Codec: 'mov_text' }))).toBe('srt');
		expect(subtitleFormatForStream(track({ Codec: null, IsTextSubtitleStream: false }))).toBe(
			'unknown'
		);
	});
});

describe('parsing SRT', () => {
	it('lit un fichier SRT réel, avec HTML et saut de ligne ASS', () => {
		const cues = parseSubtitleCues(fixture('harbor-lights.fr.srt'), 'srt');

		expect(cues).toHaveLength(2);
		expect(cues[0]).toEqual({
			start: 1,
			end: 4,
			text: 'Bienvenue à Harbor Lights.'
		});
		expect(cues[1]).toEqual({
			start: 5.5,
			end: 7.25,
			text: 'Ligne deux\ndeuxième ligne.'
		});
	});

	it('tolère le BOM, les fins de ligne CRLF et les index absents', () => {
		const cues = parseSubtitleCues(
			'\uFEFF00:00:01,000 --> 00:00:02,000\r\nBonjour\r\n\r\n00:00:03,000 --> 00:00:04,000\r\nDeux\r\n',
			'srt'
		);

		expect(cues.map((cue) => cue.text)).toEqual(['Bonjour', 'Deux']);
	});

	it('ignore les blocs malformés ou inversés au lieu de lever', () => {
		const cues = parseSubtitleCues(
			[
				'1',
				'00:00:05,000 --> 00:00:02,000',
				'inversé',
				'',
				'2',
				'pas de timing',
				'texte sans timing',
				'',
				'3',
				'00:00:06,000 --> 00:00:07,000',
				'ok',
				''
			].join('\n'),
			'srt'
		);

		expect(cues).toEqual([{ start: 6, end: 7, text: 'ok' }]);
	});

	it('ne lève pas sur du contenu qui n’est pas un sous-titre', () => {
		expect(parseSubtitleCues('n’importe quoi', 'srt')).toEqual([]);
		expect(parseSubtitleCues('', 'srt')).toEqual([]);
	});
});

describe('parsing VTT', () => {
	it('lit un fichier VTT réel, avec en-tête, NOTE et identifiant de cue', () => {
		const cues = parseSubtitleCues(fixture('harbor-lights.fr.vtt'), 'vtt');

		expect(cues).toHaveLength(2);
		expect(cues[0]).toEqual({
			start: 1,
			end: 3.5,
			text: 'Le port au petit matin.'
		});
		expect(cues[1]).toEqual({
			start: 4,
			end: 6,
			text: 'Deuxième réplique\nsur deux lignes.'
		});
	});

	it('accepte les horodatages sans heures et les réglages de cue', () => {
		const cues = parseSubtitleCues(
			'WEBVTT\n\n00:01.000 --> 00:03.250 line:90% align:center\nTexte\n',
			'vtt'
		);

		expect(cues).toEqual([{ start: 1, end: 3.25, text: 'Texte' }]);
	});

	it('ignore les blocs NOTE, STYLE et REGION complets', () => {
		const cues = parseSubtitleCues(
			[
				'WEBVTT',
				'',
				'NOTE ceci est un commentaire',
				'sur deux lignes',
				'',
				'STYLE',
				'::cue { color: red }',
				'',
				'REGION',
				'id:fr',
				'',
				'00:00:02.000 --> 00:00:03.000',
				'Visible'
			].join('\n'),
			'vtt'
		);

		expect(cues).toEqual([{ start: 2, end: 3, text: 'Visible' }]);
	});
});

describe('parsing ASS de repli', () => {
	it('convertit les dialogues ASS en cues texte quand libass est indisponible', () => {
		const cues = parseAssCues(fixture('harbor-lights.fr.ass'));

		expect(cues).toHaveLength(2);
		expect(cues[0]).toEqual({
			start: 1,
			end: 4,
			text: 'Bienvenue à Harbor Lights'
		});
		expect(cues[1]).toEqual({
			start: 5.5,
			end: 7.25,
			text: 'Deuxième réplique\nsur deux lignes.'
		});
	});

	it('respecte un ordre de colonnes Format différent', () => {
		const cues = parseAssCues(
			[
				'[Events]',
				'Format: Layer, Start, End, Style, Text',
				'Dialogue: 0,0:00:02.00,0:00:03.00,Default,Salut'
			].join('\n')
		);

		expect(cues).toEqual([{ start: 2, end: 3, text: 'Salut' }]);
	});
});

describe('cue actif avec décalage', () => {
	const cues = [
		{ start: 1, end: 4, text: 'un' },
		{ start: 5.5, end: 7.25, text: 'deux' }
	];

	it('cherche le cue à la position courante', () => {
		expect(activeSubtitleCue(cues, 2)?.text).toBe('un');
		expect(activeSubtitleCue(cues, 5.5)?.text).toBe('deux');
		expect(activeSubtitleCue(cues, 5)).toBeNull();
	});

	it('applique le décalage comme libass (temps vidéo + offset)', () => {
		expect(activeSubtitleCue(cues, 2, 1.5)?.text).toBe('un');
		expect(activeSubtitleCue(cues, 1, -1)).toBeNull();
		expect(activeSubtitleCue(cues, 4, 1.5)?.text).toBe('deux');
	});

	it('borne la fin de cue de façon inclusive, comme la référence', () => {
		expect(activeSubtitleCue(cues, 4)?.text).toBe('un');
		expect(activeSubtitleCue(cues, 7.25)?.text).toBe('deux');
	});
});

describe('URL des sous-titres (DeliveryUrl)', () => {
	it('résout un DeliveryUrl relatif et ajoute le jeton', () => {
		const url = resolveSubtitleUrl({
			deliveryUrl: '/Videos/movie-1/ms-1/Subtitles/2/Stream.subrip',
			baseUrl: 'http://jellyfin.test',
			accessToken: 'secret',
			extension: 'vtt'
		});

		expect(url).not.toBeNull();
		const parsed = new URL(url as string);
		expect(parsed.origin).toBe('http://jellyfin.test');
		expect(parsed.pathname).toBe('/Videos/movie-1/ms-1/Subtitles/2/Stream.vtt');
		expect(parsed.searchParams.get('ApiKey')).toBe('secret');
	});

	it('ne duplique pas le jeton déjà présent', () => {
		const url = resolveSubtitleUrl({
			deliveryUrl: '/Videos/a/b/Subtitles/2/Stream.vtt?api_key=deja',
			baseUrl: 'http://jellyfin.test',
			accessToken: 'secret'
		});

		expect(new URL(url as string).searchParams.get('api_key')).toBe('deja');
		expect(new URL(url as string).searchParams.get('ApiKey')).toBeNull();
	});

	it('laisse une URL externe intacte et n’expose jamais le jeton', () => {
		const url = resolveSubtitleUrl({
			deliveryUrl: 'https://subtitles.example/harbor.srt',
			baseUrl: 'http://jellyfin.test',
			accessToken: 'secret',
			extension: 'vtt'
		});

		expect(url).toBe('https://subtitles.example/harbor.srt');
	});

	it('construit le chemin de la référence quand DeliveryUrl manque', () => {
		const url = resolveSubtitleUrl({
			baseUrl: 'http://jellyfin.test/',
			accessToken: 'secret',
			itemId: 'movie-1',
			mediaSourceId: 'ms-1',
			index: 3,
			extension: 'ass'
		});

		const parsed = new URL(url as string);
		expect(parsed.pathname).toBe('/Videos/movie-1/ms-1/Subtitles/3/Stream.ass');
		expect(parsed.searchParams.get('ApiKey')).toBe('secret');
	});

	it('rend null sans aucun moyen de construire l’URL', () => {
		expect(resolveSubtitleUrl({ baseUrl: 'http://jellyfin.test' })).toBeNull();
	});
});

describe('choix de la piste par préférences de langue', () => {
	const english = track({
		Index: 2,
		Language: 'eng',
		DisplayTitle: 'English',
		IsDefault: true,
		IsForced: false
	});
	const french = track({
		Index: 4,
		Language: 'fre',
		DisplayTitle: 'Français',
		IsDefault: false,
		IsForced: false
	});
	const forcedEnglish = track({
		Index: 5,
		Language: 'eng',
		DisplayTitle: 'English forced',
		IsForced: true
	});
	const forcedFrench = track({
		Index: 6,
		Language: 'fre',
		DisplayTitle: 'Français forced',
		IsForced: true
	});

	it('respecte le choix explicite « aucun »', () => {
		expect(selectSubtitleIndex([english, french], { mode: 'None' })).toBe(-1);
	});

	it('en mode Default, garde l’index choisi par le serveur', () => {
		expect(
			selectSubtitleIndex([english, french], { mode: 'Default', serverDefaultIndex: 2 })
		).toBe(2);
		expect(selectSubtitleIndex([english, french], { mode: '', serverDefaultIndex: -1 })).toBe(-1);
	});

	it('prend la langue préférée quand le serveur n’a rien imposé', () => {
		expect(
			selectSubtitleIndex([english, french], {
				mode: '',
				languagePreference: 'fre',
				serverDefaultIndex: null
			})
		).toBe(4);
	});

	it('Always prend la langue préférée, sinon la première piste non forcée', () => {
		expect(
			selectSubtitleIndex([english, french], { mode: 'Always', languagePreference: 'fre' })
		).toBe(4);
		expect(selectSubtitleIndex([english, french], { mode: 'Always' })).toBe(2);
	});

	it('OnlyForced ne garde que les pistes forcées de la langue préférée', () => {
		expect(
			selectSubtitleIndex([english, french, forcedEnglish, forcedFrench], {
				mode: 'OnlyForced',
				languagePreference: 'fre'
			})
		).toBe(6);
		expect(
			selectSubtitleIndex([english, french, forcedEnglish], {
				mode: 'OnlyForced',
				languagePreference: 'fre'
			})
		).toBe(-1);
	});

	it('Smart ne montre un sous-titre que si la langue audio diffère', () => {
		expect(
			selectSubtitleIndex([english, french], {
				mode: 'Smart',
				languagePreference: 'fre',
				audioLanguage: 'eng'
			})
		).toBe(4);
		expect(
			selectSubtitleIndex([english, french], {
				mode: 'Smart',
				languagePreference: 'fre',
				audioLanguage: 'fre'
			})
		).toBe(-1);
	});

	it('compare les codes ISO 639-1 et 639-2, et accepte une liste', () => {
		expect(
			selectSubtitleIndex([english, french], { mode: 'Always', languagePreference: 'fr' })
		).toBe(4);
		expect(
			selectSubtitleIndex([english, french], { mode: 'Always', languagePreference: 'eng|fre' })
		).toBe(2);
	});

	it('ignore les pistes non lisibles et rend null sans sous-titre', () => {
		expect(selectSubtitleIndex([], { mode: 'Always', languagePreference: 'fre' })).toBeNull();
		expect(
			selectSubtitleIndex([track({ Index: 2, DeliveryMethod: 'Encode' })], {
				mode: 'Always',
				languagePreference: 'fre'
			})
		).toBeNull();
	});

	it('se rabat sur le défaut serveur pour un mode inconnu', () => {
		expect(
			selectSubtitleIndex([english, french], { mode: 'Futur', serverDefaultIndex: 2 })
		).toBe(2);
	});
});

describe('comportement de rendu par format', () => {
	it('rend le texte et l’ASS, jamais les formats image', () => {
		expect(resolveSubtitleRenderKind(track({ Codec: 'subrip' }))).toBe('text');
		expect(resolveSubtitleRenderKind(track({ Codec: 'vtt' }))).toBe('text');
		expect(resolveSubtitleRenderKind(track({ Codec: 'ass' }))).toBe('ass');
		expect(resolveSubtitleRenderKind(track({ Codec: 'ssa' }))).toBe('ass');
		expect(resolveSubtitleRenderKind(track({ Codec: 'pgssub' }))).toBe('bitmap');
		expect(resolveSubtitleRenderKind(track({ Codec: 'dvdsub' }))).toBe('bitmap');
		expect(resolveSubtitleRenderKind(track({ Codec: 'vobsub' }))).toBe('bitmap');
	});

	it('ne rend rien quand le serveur incruste le sous-titre', () => {
		expect(resolveSubtitleRenderKind(track({ Codec: 'ass', DeliveryMethod: 'Encode' }))).toBe(
			'burn-in'
		);
		expect(resolveSubtitleRenderKind(track({ Codec: 'subrip', DeliveryMethod: 'Encode' }))).toBe(
			'burn-in'
		);
	});

	it('ne rend rien pour un format inconnu', () => {
		expect(resolveSubtitleRenderKind(track({ Codec: 'inconnu', IsTextSubtitleStream: false }))).toBe(
			'none'
		);
	});
});

describe('apparence des sous-titres', () => {
	it('reproduit les tailles et la position de la référence', () => {
		expect(subtitleAppearanceStyles(DEFAULT_SUBTITLE_APPEARANCE).text['font-size']).toBe('1.36em');
		expect(
			subtitleAppearanceStyles({ ...DEFAULT_SUBTITLE_APPEARANCE, textSize: 'large' }).text[
				'font-size'
			]
		).toBe('1.72em');
		expect(
			subtitleAppearanceStyles({ ...DEFAULT_SUBTITLE_APPEARANCE, textSize: 'smaller' }).text[
				'font-size'
			]
		).toBe('.8em');

		const bottom = subtitleAppearanceStyles({ ...DEFAULT_SUBTITLE_APPEARANCE, verticalPosition: -3 });
		expect(bottom.container).toEqual({ bottom: '2.7em', top: '' });

		const top = subtitleAppearanceStyles({ ...DEFAULT_SUBTITLE_APPEARANCE, verticalPosition: 3 });
		expect(top.container).toEqual({ bottom: '', top: '4.05em' });
	});

	it('applique couleur, fond, graisse, police et ombre', () => {
		const appearance: SubtitleAppearance = {
			...DEFAULT_SUBTITLE_APPEARANCE,
			textColor: '#ffcc00',
			textBackground: '#00000099',
			textWeight: 'bold',
			font: 'console',
			dropShadow: 'uniform'
		};
		const styles = subtitleAppearanceStyles(appearance);

		expect(styles.text.color).toBe('#ffcc00');
		expect(styles.text['background-color']).toBe('#00000099');
		expect(styles.text['font-weight']).toBe('bold');
		expect(styles.text['font-family']).toContain('Consolas');
		expect(styles.text['text-shadow']).toContain('black');
	});
});

describe('décalage et taille persistés', () => {
	it('borne et arrondit le décalage à 0,1 s', () => {
		expect(clampSubtitleOffset(99)).toBe(60);
		expect(clampSubtitleOffset(-99)).toBe(-60);
		expect(clampSubtitleOffset(1.234)).toBe(1.2);
		expect(clampSubtitleOffset(Number.NaN)).toBe(0);
	});

	it('ajoute un pas de 0,5 s sans dérive flottante', () => {
		expect(adjustSubtitleOffset(1, 0.5)).toBe(1.5);
		expect(adjustSubtitleOffset(0.1, 0.2)).toBe(0.3);
		expect(adjustSubtitleOffset(59.8, 0.5)).toBe(60);
		expect(adjustSubtitleOffset(-59.8, -0.5)).toBe(-60);
	});

	it('parcourt les tailles de la référence dans l’ordre', () => {
		expect(nextSubtitleTextSize('', 1)).toBe('large');
		expect(nextSubtitleTextSize('', -1)).toBe('small');
		expect(nextSubtitleTextSize('extralarge', 1)).toBe('extralarge');
		expect(nextSubtitleTextSize('smaller', -1)).toBe('smaller');
		expect(nextSubtitleTextSize('inconnu', 1)).toBe('large');
	});

	it('persiste le décalage sous la clé utilisateur de la référence', () => {
		const storage = memoryStorage();
		const store = createPrefsStore({ storage, userId: 'user-34' });

		expect(store.get(prefs.subtitleOffset)).toBe(0);
		store.set(prefs.subtitleOffset, -1.5);

		expect(storage.values.get('user-34-subtitleoffset')).toBe('-1.5');
		expect(store.get(prefs.subtitleOffset)).toBe(-1.5);
	});
});
