/**
 * Modèle d'affichage des paroles (#48).
 *
 * La référence (`jellyfin-web@6d967b1`, `apps/legacy/controllers/lyrics.js`)
 * décide qu'un texte est synchronisé en testant la présence de `Start` sur la
 * **première** ligne, puis choisit la ligne active avec
 * `findLastIndex(lyric => lyric.Start <= time)`. Ce module reprend ces deux
 * règles, sans DOM ni état, pour qu'elles soient testables isolément.
 *
 * `Start` est en ticks (10 000 000 par seconde), comme `playbackManager.currentTime() * 10000`.
 */
import type { LyricDto } from '../api/index.js';

export interface LyricLineView {
	/** Texte brut de la ligne ; vide pour un silence musical. */
	readonly text: string;
	/** Début en ticks, ou `null` quand la ligne n'est pas horodatée. */
	readonly startTicks: number | null;
}

function toStartTicks(value: number | null | undefined): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Convertit la réponse serveur en lignes affichables, sans perdre les silences. */
export function normalizeLyrics(
	dto: Pick<LyricDto, 'Lyrics'> | null | undefined
): LyricLineView[] {
	const lyrics = dto?.Lyrics;
	if (!Array.isArray(lyrics)) return [];

	return lyrics.map((line) => ({
		text: typeof line.Text === 'string' ? line.Text : '',
		startTicks: toStartTicks(line.Start)
	}));
}

/** Vrai quand la première ligne porte un `Start` numérique (règle de la référence). */
export function isSynchronized(lines: readonly LyricLineView[]): boolean {
	return lines[0]?.startTicks !== null && lines[0]?.startTicks !== undefined;
}

/**
 * Index de la dernière ligne commencée à `positionTicks`, `-1` avant la
 * première. Les lignes sans horodatage sont ignorées, comme `Start <= time`
 * sur `undefined` (toujours faux).
 */
export function lineIndexAt(
	positionTicks: number,
	lines: readonly LyricLineView[]
): number {
	if (!Number.isFinite(positionTicks)) return -1;

	let index = -1;
	for (let position = 0; position < lines.length; position += 1) {
		const start = lines[position]?.startTicks;
		if (start !== null && start !== undefined && start <= positionTicks) {
			index = position;
		}
	}

	return index;
}
