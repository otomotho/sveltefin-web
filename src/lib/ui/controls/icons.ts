/*
 * Jeu d'icônes de l'interface (issue 263).
 *
 * Pourquoi un jeu fermé plutôt que des glyphes Unicode : un caractère comme
 * `★` ou `▶` est rendu par la police système, qui peut le remplacer par un
 * emoji — couleur, taille et alignement deviennent imprévisibles. Ici, un seul
 * tracé de référence, grille de 24, épaisseur de trait constante.
 *
 * Ajouter une icône = ajouter une entrée. Ne pas mélanger des tracés de
 * provenances différentes : c'est ce qui fait une interface assemblée.
 */

export interface IconDefinition {
	/** Données de tracé, viewBox 0 0 24 24. */
	readonly d: string;
	/** `true` : silhouette pleine. `false` : tracé au trait (2 px). */
	readonly filled?: boolean;
	/** Tracés supplémentaires, même viewBox (chevrons, barres, etc.). */
	readonly extra?: readonly string[];
}

export const ICONS = {
	play: { d: 'M8 5v14l11-7z', filled: true },
	pause: { d: 'M7 5h4v14H7zM13 5h4v14h-4z', filled: true },
	star: {
		d: 'M12 3.5l2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.9l6.1-.8z',
		filled: true
	},
	heart: { d: 'M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z', filled: true },
	check: { d: 'M4 12.5l5 5L20 6.5' },
	close: { d: 'M6 6l12 12M18 6L6 18' },
	plus: { d: 'M12 5v14M5 12h14' },
	minus: { d: 'M5 12h14' },
	search: { d: 'M20 20l-4-4', extra: ['M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0z'] },
	home: { d: 'M12 3 2 12h3v9h6v-6h2v6h6v-9h3z', filled: true },
	films: {
		d: 'M3 4h18v16H3z',
		extra: ['M8 4v16M16 4v16']
	},
	series: { d: 'M3 5h18v14H3z', extra: ['M8 19v2M16 19v2'] },
	user: { d: 'M4 21c0-4 4-6 8-6s8 2 8 6', extra: ['M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'] },
	settings: {
		d: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
		extra: ['M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1']
	},
	tasks: { d: 'M4 6h16M4 12h16M4 18h10' },
	library: { d: 'M3 4h18v16H3z', extra: ['M3 9h18'] },
	chevronRight: { d: 'M9 6l6 6-6 6' },
	chevronDown: { d: 'M6 9l6 6 6-6' },
	warning: { d: 'M12 3l9 16H3z', extra: ['M12 9v5M12 17h.01'] },
	refresh: { d: 'M4 12a8 8 0 1 0 2.4-5.7', extra: ['M4 4v4h4'] },
	volume: { d: 'M4 9h4l5-4v14l-5-4H4z', filled: true },
	subtitles: { d: 'M3 5h18v14H3z', extra: ['M7 14h4M13 14h4'] },
	fullscreen: { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' }
} as const satisfies Record<string, IconDefinition>;

export type IconName = keyof typeof ICONS;
