// `#/home` is declared but not executable: issue #19 (real home page) is still
// open on main. Declaring it keeps the registry honest — `--list` shows it,
// selecting it explicitly exits 2 with this reason, and the default run never
// silently skips it. Same contract as the parity registry for pending screens.

export default {
	id: 'home',
	title: 'Accueil',
	status: 'pending',
	reason:
		'#19 « page d’accueil (sections, reprendre, à suivre, récents) » n’est pas mergée : ' +
		'#/home est encore le placeholder du squelette. Repasser en `active` en même temps que #19.'
};
