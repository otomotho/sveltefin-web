// `home` — declared, not runnable yet.
//
// Sveltefin has no home screen before M2: comparing a placeholder against the
// reference library grid would either always fail or, worse, be silenced with
// a broad ignore list. The scenario is therefore `pending` and the runner
// refuses it explicitly. When M2 lands, replace this stub with the real flow
// (same driver shape as `login.mjs`) and flip `status` to `active`.

const home = {
	id: 'home',
	title: 'Accueil et chargement des bibliothèques',
	status: 'pending',
	reason:
		'L’écran d’accueil Sveltefin est un placeholder jusqu’à M2 (#19 et suivants) : ' +
		'comparer la grille de bibliothèques de jellyfin-web avec un placeholder ne prouverait rien. ' +
		'Le scénario sera activé avec le premier écran d’accueil réel.'
};

export default home;
