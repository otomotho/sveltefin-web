/**
 * Icône de bibliothèque, alignée sur `getLibraryIcon` de la référence
 * (`jellyfin-web@6d967b1`, `src/utils/image.ts`) : Material Icons `24px`.
 *
 * Les tracés proviennent du jeu officiel Google Material Icons (Apache-2.0),
 * voir NOTICE. Seuls les pictogrammes utilisés par les vues d'accueil sont
 * embarqués : pas de police ni de dépendance supplémentaire.
 */
export type LibraryIconName =
	| 'movie'
	| 'tv'
	| 'music_note'
	| 'book'
	| 'photo'
	| 'live_tv'
	| 'queue'
	| 'video_library'
	| 'music_video'
	| 'videocam'
	| 'folder';

const ICON_PATHS: Record<LibraryIconName, string> = {
	movie:
		'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
	tv: 'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z',
	music_note:
		'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
	book: 'M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z',
	photo:
		'M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
	live_tv:
		'M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3c-1.1 0-2 .89-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.11-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z',
	queue:
		'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z',
	video_library:
		'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8 12.5v-9l6 4.5-6 4.5z',
	music_video:
		'M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zM8 15c0-1.66 1.34-3 3-3 .35 0 .69.07 1 .18V6h5v2h-3v7.03c-.02 1.64-1.35 2.97-3 2.97-1.66 0-3-1.34-3-3z',
	videocam:
		'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
	folder:
		'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z'
};

/** Même correspondance que `getLibraryIcon` de la référence. */
export function libraryIconName(collectionType: string | null | undefined): LibraryIconName {
	switch (collectionType) {
		case 'movies':
			return 'movie';
		case 'music':
			return 'music_note';
		case 'homevideos':
		case 'photos':
			return 'photo';
		case 'livetv':
			return 'live_tv';
		case 'tvshows':
			return 'tv';
		case 'musicvideos':
			return 'music_video';
		case 'books':
			return 'book';
		case 'boxsets':
			return 'video_library';
		case 'playlists':
			return 'queue';
		case 'channels':
			return 'videocam';
		default:
			return 'folder';
	}
}

export function libraryIconPath(name: LibraryIconName): string {
	return ICON_PATHS[name];
}
