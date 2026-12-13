// `home` — le même accueil joué sur les deux clients, même serveur.
//
// Ce scénario prouve le premier écran de contenu (M2) :
//   - séquence API des sections : Views, Resume (vidéo/audio/livre), NextUp,
//     puis un Latest par vue, avec les query exactes comparées ;
//   - état DOM stable : titres des sections visibles, nombre de cartes par
//     section, liens de carte présents.
//
// Rien de ce qui est propre à la coquille applicative (bootstrap, session,
// QuickConnect, SyncPlay, Playback/BitrateTest…) n'est comparé ici : le
// scénario `login` couvre l'authentification, `home` couvre le contenu.
//
// Les fixtures QA sont versionnées : 5 bibliothèques (Books, Movies, Music,
// Photos, Shows) et leurs éléments. L'administrateur n'a aucun état de reprise,
// donc les sections Resume/NextUp sont vides et masquées des deux côtés — les
// appels correspondants sont quand même émis et comparés.

import login from './login.mjs';

/** Sections visibles attendues, dans l'ordre de la référence (admin sans reprise). */
const SECTIONS = [
	{ slug: 'my-media', title: 'Mes médias' },
	{ slug: 'latest-books', title: 'Books, ajouts récents' },
	{ slug: 'latest-movies', title: 'Movies, ajouts récents' },
	{ slug: 'latest-music', title: 'Music, ajouts récents' },
	{ slug: 'latest-photos', title: 'Photos, ajouts récents' },
	{ slug: 'latest-shows', title: 'Shows, ajouts récents' }
];

// Dernière section rendue : sert de marqueur « accueil complet » pour les deux
// clients. Un changement de fixtures rend l'attente visible (timeout explicite),
// jamais un succès silencieux.
const LAST_SECTION = SECTIONS.at(-1).title;

/**
 * Compte les cartes d'une section, ciblée par son titre (stable côté serveur).
 * La référence marque une carte par `.cardContent` (le conteneur d'image est
 * dupliqué : `.card` donnerait le double), Sveltefin par `home-card`.
 */
function cardCountProbe({ slug, title }) {
	return {
		id: `cards:${slug}`,
		extract: 'count',
		selectors: {
			reference: `#indexPage .verticalSection:has(.sectionTitle:text-is(${JSON.stringify(title)})) .cardContent`,
			sveltefin: `[data-testid="home-section"]:has(h2.section-title:has-text(${JSON.stringify(title)})) [data-testid="home-card"]`
		}
	};
}

const home = {
	id: 'home',
	title: 'Accueil et chargement des bibliothèques',
	status: 'active',

	api: {
		// Un seul label par endpoint : le comparateur apparie méthode + chemin,
		// puis rend la query RÉELLE de chaque entrée. Les 3 Resume (Video, Audio,
		// Book) et les 5 Latest (un par vue, avec `limit` 30 pour Music) sont donc
		// comparés individuellement, query comprise, dans l'ordre de la trace.
		sequence: [
			{ label: 'Views', method: 'GET', path: '/UserViews' },
			{ label: 'Resume', method: 'GET', path: '/UserItems/Resume' },
			{ label: 'NextUp', method: 'GET', path: '/Shows/NextUp' },
			{ label: 'Latest', method: 'GET', path: '/Items/Latest' }
		],
		ordered: true,
		dedupe: true,
		query: 'exact',
		status: true,
		note:
			'Comparés : `Views`, `Resume` ×3 (Video, Audio, Book), `NextUp`, `Latest` ×5 (une par vue, `limit` 30 pour Music). ' +
			'Query **exactes** (userId, limit, fields, enableImageTypes, mediaTypes, parentId…). ' +
			'Tolérances explicites : ordre strict mais **doublons de rechargement fusionnés** (le harnais recharge la page ' +
			'après la capture pour prouver la session : les mêmes appels repartent une seconde fois à l’identique), et ' +
			'`nextUpDateCutoff` masqué (date dérivée de l’horloge, « aujourd’hui − maxDays »). ' +
			'Les appels de coquille (session, QuickConnect, SyncPlay, BitrateTest) et `GET /Users/{id}` sont hors périmètre : ' +
			'ils appartiennent au scénario `login`, pas au contenu de l’accueil. La référence et Sveltefin utilisent le même ' +
			'`GET /UserViews` (aucun alias nécessaire ici).'
	},

	// `nextUpDateCutoff` est calculé depuis l'horloge de chaque navigateur : deux
	// runs qui franchissent minuit compareraient deux dates différentes pour un
	// appel pourtant identique. Masqué des deux côtés, la forme est toujours
	// vérifiée par la query exacte des autres paramètres.
	masks: ['\\d{4}-\\d{2}-\\d{2}'],

	dom: {
		// La connexion est déjà couverte par `login` : seule la phase `after`
		// (accueil chargé) est sondée ici.
		before: [],
		after: [
			{
				id: 'section-titles',
				extract: 'texts',
				// `:not(.hide)` écarte les sections vides que la référence laisse
				// dans le DOM ; Sveltefin ne les rend pas du tout. Dans les deux
				// cas, seules les sections visibles sont comparées.
				selectors: {
					reference: '#indexPage .verticalSection:not(.hide) .sectionTitle',
					sveltefin: '[data-testid="home-section"] h2.section-title'
				}
			},
			...SECTIONS.map(cardCountProbe),
			{
				id: 'card-links',
				extract: 'count',
				selectors: {
					reference: '.homeSectionsContainer .cardContent[href^="#"]',
					sveltefin: '[data-testid="home-card"][href^="#"]'
				}
			}
		]
	},

	probes: [
		{ phase: 'after', id: 'section-titles' },
		...SECTIONS.map(({ slug }) => ({ phase: 'after', id: `cards:${slug}` })),
		{ phase: 'after', id: 'card-links' }
	],

	drivers: {
		// Même entrée en matière que `login` (sélecteur d'utilisateurs publics
		// côté référence, garde « connexion requise » côté Sveltefin) ; seul le
		// marqueur d'accueil change : il attend la DERNIÈRE section, donc toutes
		// les données sont chargées avant la capture et la comparaison.
		reference: {
			...login.drivers.reference,
			homeReady: `#indexPage .sectionTitle:text-is(${JSON.stringify(LAST_SECTION)})`
		},
		sveltefin: {
			...login.drivers.sveltefin,
			homeReady: `[data-testid="home-section"] h2.section-title:has-text(${JSON.stringify(LAST_SECTION)})`
		}
	}
};

export default home;
