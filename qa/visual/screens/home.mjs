// Visible gate — `home` screen (issue #19, merged as #104).
//
// The screen needs a real session: each view logs in through the real form
// against the disposable server, so the data (fixtures, resume states) is the
// one provisioned by the parity harness. Item images never come from the
// server: the renderer answers every `/Items/*/Images/**` request with a
// synthetic SVG keyed by the item id (see container/render.mjs), so no
// baseline depends on fixture artwork. States that need a different server
// answer install their route *before* opening the screen.

import { VIEWPORTS } from '../config.mjs';

const { mobile, desktop, tv } = VIEWPORTS;

async function login(page, { ids }) {
	// The standard account carries the provisioned states (watched, resume,
	// favorite), so the home sections are the ones a real user sees; the admin
	// account has no playback history and would leave the resume/next-up
	// sections empty. `user` has EnableAllFolders, like the reference scenario.
	const account = ids.credentials.user;
	await page.getByLabel(/^utilisateur$/i).fill(account.username);
	await page.getByLabel(/^mot de passe$/i).fill(account.password);
	await page.getByRole('button', { name: /^se connecter$/i }).click();
	await page.waitForURL(/#\/home$/, { timeout: 25_000 });
	await page.getByTestId('home-page').waitFor();
}

async function waitForSections(page) {
	await page.waitForFunction(
		() => {
			const sections = [...document.querySelectorAll('[data-testid="home-section"]')];
			return (
				sections.length > 0 &&
				sections.every((section) => {
					const status = section.getAttribute('data-section-status');
					return status === 'ready' || status === 'error';
				})
			);
		},
		{ timeout: 25_000 }
	);
}

// Only the images that intersect the viewport are painted: lazy images below
// the fold never need to load for the capture. Waiting on visible images is
// what removes the "sometimes the poster is missing" flake.
async function waitForVisibleImages(page) {
	await page.waitForFunction(
		() =>
			[...document.images].every((image) => {
				const box = image.getBoundingClientRect();
				const visible =
					box.width > 0 &&
					box.height > 0 &&
					box.bottom > 0 &&
					box.top < window.innerHeight &&
					box.right > 0 &&
					box.left < window.innerWidth;
				return !visible || (image.complete && image.naturalWidth > 0);
			}),
		{ timeout: 20_000 }
	);
}

async function open(page, { origin, ids }) {
	await page.goto(`${origin}/web/#/login`, { waitUntil: 'domcontentloaded' });
	await page.getByRole('heading', { level: 1, name: /merci de vous identifier/i }).waitFor();
	await login(page, { ids });
}

const before = {
	async chargement(page) {
		// Hold the first home request open so the skeleton (same geometry as the
		// real sections) is the captured state.
		await page.route('**/UserViews**', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 3_000));
			await route.continue().catch(() => {});
		});
	},

	async vide(page) {
		// No library at all: the store goes straight to its `empty` status.
		await page.route('**/UserViews**', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ Items: [], TotalRecordCount: 0 })
			})
		);
	},

	async erreur(page) {
		// One section fails, the others keep loading: the page stays usable and
		// the section shows its own "Réessayer".
		await page.route('**/Shows/NextUp**', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ message: 'boom' })
			})
		);
	}
};

const states = {
	async initial(page) {
		await waitForSections(page);
		await page.getByRole('heading', { level: 2, name: 'Mes médias' }).waitFor();
		await waitForVisibleImages(page);
	},

	async chargement(page) {
		await page.getByTestId('home-skeleton-card').first().waitFor();
	},

	async vide(page) {
		await page.getByRole('heading', { level: 1, name: /il n'y a rien ici/i }).waitFor();
	},

	async erreur(page) {
		await page.getByRole('alert').first().waitFor();
		await waitForSections(page);
		await page.getByRole('heading', { level: 2, name: 'Mes médias' }).waitFor();
		await waitForVisibleImages(page);
	},

	async 'focus-clavier'(page) {
		await waitForSections(page);
		await waitForVisibleImages(page);

		for (let index = 0; index < 80; index += 1) {
			await page.keyboard.press('Tab');
			const testid = await page.evaluate(
				() => document.activeElement?.getAttribute('data-testid') ?? ''
			);
			if (testid === 'home-card') break;
		}
		await page.waitForFunction(
			() => document.activeElement?.getAttribute('data-testid') === 'home-card',
			{ timeout: 5_000 }
		);
	}
};

export default {
	id: 'home',
	title: 'Accueil',
	status: 'active',
	before,
	open,
	states,
	// No clock, no relative date and no counter on the cards: the year and the
	// resume progress come from the deterministic fixtures. The server name is
	// fixed by provisioning; the card images are synthetic (see render.mjs).
	masks: {},
	// Mechanical visual rules (#123). Le billboard est volontairement plein bord ;
	// ce sont donc les enfants du conteneur borné (rangées, états vides/erreur)
	// qui doivent s'aligner sur le bord du header. `visually-hidden` est exclu :
	// ces nœuds ne font pas partie de la colonne visible.
	rules: {
		column: {
			// Mobile : le bandeau. Desktop/TV : plus de bandeau, le conteneur borné
			// des rangées porte la même gouttière de contenu.
			header: '.header-inner, .home-rows, .home-body',
			blocks:
				'[data-testid="home-page"] .home-rows > :not(.visually-hidden), [data-testid="home-page"] .home-body > :not(.visually-hidden)'
		},
		contrast: [
			{ name: 'titre', selector: '.section-title, .empty .title, .error .title' },
			{ name: 'corps', selector: '.card-title, .empty .description, .error .message' },
			{ name: 'muted', selector: '.card-parent, .card-meta, .empty .description' }
		],
		truncate: { allow: ['.card-parent', '.card-meta'] }
	},
	// The 500 below is the state under test, not a defect.
	expectedConsole: {
		erreur: [/the server responded with a status of 500/i, /500 \(Internal Server Error\)/]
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
