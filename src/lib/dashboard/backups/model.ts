/**
 * Modèle de l'écran `#/dashboard/backups` (#66) : sauvegardes du serveur.
 *
 * Référence : `jellyfin-web@6d967b1`, `apps/dashboard/routes/backups` et
 * `features/backups`. La liste est triée du plus récent au plus ancien comme
 * `useBackups.ts` ; les manifestes ne portent ni taille ni nom d'archive (le
 * `Path` fait foi), donc l'écran n'invente aucune colonne « taille ».
 */
import type { BackupManifestDto, BackupOptionsDto, TaskInfo } from '#lib/api/index.js';

/** Sauvegardes triées du plus récent au plus ancien, sans muter l'entrée. */
export function sortBackups(entries: readonly BackupManifestDto[]): BackupManifestDto[] {
	return [...entries].sort((left, right) => {
		if (left.DateCreated && right.DateCreated) {
			return new Date(right.DateCreated).getTime() - new Date(left.DateCreated).getTime();
		}

		return 0;
	});
}

/** Tâches planifiées actives (`Running` ou `Cancelling`), hors `Idle`. */
export function activeTasks(tasks: readonly TaskInfo[]): TaskInfo[] {
	return tasks.filter((task) => task.State === 'Running' || task.State === 'Cancelling');
}

/** Noms des tâches actives, pour l'avertissement avant création. */
export function runningTaskNames(tasks: readonly TaskInfo[]): string[] {
	return activeTasks(tasks)
		.map((task) => task.Name)
		.filter((name): name is string => Boolean(name));
}

/**
 * Options de création : la base de données est toujours incluse (case cochée et
 * désactivée dans la référence), les trois autres contenus sont optionnels.
 */
export function backupOptionsFromSelection(selection: {
	readonly metadata: boolean;
	readonly subtitles: boolean;
	readonly trickplay: boolean;
}): BackupOptionsDto {
	return {
		Database: true,
		Metadata: selection.metadata,
		Subtitles: selection.subtitles,
		Trickplay: selection.trickplay
	};
}

/** Date de création au format de la référence (`Intl`, date et heure courtes). */
export function formatBackupDate(value: string | undefined, locale: string): string {
	if (!value) return '';
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return '';

	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short'
	}).format(date);
}

/** Clé de liste stable : le chemin sert d'identité, avec repli sur l'index. */
export function backupIdentity(entry: BackupManifestDto, index: number): string {
	return entry.Path || `backup-${index}`;
}
