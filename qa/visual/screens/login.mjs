// Visible gate — `login` screen.
//
// Every view is a deterministic state of the real screen rendered from our
// static build, served by nginx next to a disposable Jellyfin server. The
// screen module only describes *what to do*; the renderer owns the context
// (viewport, locale, color scheme, keyboard) and the capture.

import { VIEWPORTS } from '../config.mjs';

const { mobile, desktop, tv } = VIEWPORTS;

const BAD_PASSWORD = 'mot-de-passe-invalide-visual';

async function open(page, { origin }) {
	// Quick Connect démarre tout seul en 1920 et le serveur renvoie un code
	// aléatoire : on le fige pour que la capture soit reproductible.
	await page.route('**/QuickConnect/Initiate', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ Secret: 'visual-secret', Code: '123456', Authenticated: false })
		})
	);
	await page.goto(`${origin}/web/#/login`, { waitUntil: 'domcontentloaded' });
	await page.getByRole('heading', { level: 1, name: /merci de vous identifier/i }).waitFor();
	await page.waitForFunction(() => document.activeElement?.id === 'login-username');
}

async function waitForAlert(page) {
	const alert = page.getByRole('alert');
	await alert.waitFor();
	await alert.getByText(/nom d'utilisateur ou mot de passe incorrect/i).waitFor();
}

const states = {
	async initial() {
		// Nothing to do: the screen is at rest, with the username focused.
	},

	async vide(page) {
		// Empty submission: the form refuses locally, without a network call.
		await page.getByRole('button', { name: /^se connecter$/i }).click();
		await waitForAlert(page);
	},

	async erreur(page, { ids }) {
		const admin = ids.credentials.admin;
		await page.getByLabel(/^utilisateur$/i).fill(admin.username);
		await page.getByLabel(/^mot de passe$/i).fill(BAD_PASSWORD);
		await page.getByRole('button', { name: /^se connecter$/i }).click();
		await waitForAlert(page);
	},

	async chargement(page, { ids }) {
		// Hold the real authentication request open long enough to capture the
		// busy state; the context is closed right after the screenshot, so the
		// delayed continuation never reaches a settled screen.
		await page.route('**/Users/AuthenticateByName', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 3_000));
			await route.continue().catch(() => {});
		});

		const admin = ids.credentials.admin;
		await page.getByLabel(/^utilisateur$/i).fill(admin.username);
		await page.getByLabel(/^mot de passe$/i).fill(admin.password);
		await page.getByRole('button', { name: /^se connecter$/i }).click({ noWaitAfter: true });
		await page.waitForFunction(
			() => document.querySelector('form button[type="submit"]')?.getAttribute('aria-busy') === 'true'
		);
		// La requête est retenue 3 s : la capture se fait sur l'état « occupé ».
		// (L'ancien wait sur /connexion/ est ambigu depuis Quick Connect.)
	},

	async 'focus-clavier'(page) {
		// The screen focuses the username on mount; one Tab reaches the password
		// field through the real keyboard path, with its visible focus ring.
		await page.keyboard.press('Tab');
		await page.waitForFunction(() => document.activeElement?.id === 'login-password');
	}
};

export default {
	id: 'login',
	title: 'Connexion',
	status: 'active',
	open,
	states,
	// Dynamic zones are hidden (visibility, not display: it keeps geometry) in
	// both baseline and current. Login has none today: the server name comes from
	// the fixed provisioning, and nothing shows a clock or a counter.
	masks: {},
	// Mechanical visual rules (#123). `column` compares each main block's left
	// box edge to the header's content edge; `contrast` names the title/body/
	// muted pairs checked on resolved colors; `truncate.allow` is the narrow
	// escape hatch for deliberate ellipses (`data-allow-truncate` is the
	// canonical marker for elements the source owns).
	rules: {
		column: {
			header: '.panel > .brand',
			blocks:
				'.panel > h1, .panel > .login-form, .panel > .secondary, .panel > .recents, .panel > .notice, .panel > .alert, .panel > .state'
		},
		contrast: [
			{ name: 'titre', selector: '.panel > h1' },
			{ name: 'corps', selector: '.field label' },
			{ name: 'muted', selector: '.server-line' }
		],
		truncate: { allow: ['.server-name', '.recent-name'] }
	},
	// Network failures that are part of the state under test, not defects.
	expectedConsole: {
		erreur: [/the server responded with a status of 401/i, /401 \(Unauthorized\)/]
	},
	views: [
		{ name: 'initial-390x844', viewport: mobile, state: 'initial' },
		{ name: 'initial-1440x900', viewport: desktop, state: 'initial' },
		{ name: 'initial-1920x1080', viewport: tv, state: 'initial' },
		{ name: 'chargement-1440x900', viewport: desktop, state: 'chargement' },
		{ name: 'vide-1440x900', viewport: desktop, state: 'vide' },
		{ name: 'erreur-390x844', viewport: mobile, state: 'erreur' },
		{ name: 'erreur-1440x900', viewport: desktop, state: 'erreur' },
		{ name: 'focus-clavier-1440x900', viewport: desktop, state: 'focus-clavier' }
	]
};
