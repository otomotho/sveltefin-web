// `login` — the M0 smoke: the same admin signs in on both clients.
//
// Opening `/web/` is the only client-specific navigation: the reference shows
// its public-user picker first (`/Users/Public`), Sveltefin starts on its
// "sign-in required" guard. Both then use the same fields, labels and submit.
//
// The compared API sequence is the authentication path only:
//   1. POST /Users/AuthenticateByName  (submit)
//   2. GET  /Users/Me                  (reload: persisted session)
// The full trace stays in report.json; home-screen calls are out of scope
// until the M2 screens exist (tracked by the pending `home` scenario).

const login = {
	id: 'login',
	title: 'Connexion administrateur et session persistée',
	status: 'active',

	api: {
		// Both clients restore the session by fetching the current user, but the
		// reference goes through `GET /Users/{id}` (legacy apiclient) while
		// Sveltefin uses `GET /Users/Me`. Same semantic call, declared alias:
		// raw paths stay visible in report.json, the compared label does not.
		sequence: [
			{
				label: 'AuthenticateByName',
				method: 'POST',
				path: '/Users/AuthenticateByName'
			},
			{
				label: 'current user',
				method: 'GET',
				path: /^\/Users\/(?:Me|[0-9a-fA-F-]{32,36})$/
			}
		],
		ordered: true,
		note:
			'La référence restaure la session via `GET /Users/{id}` (apiclient historique), Sveltefin via `GET /Users/Me` : ' +
			'même appel sémantique, alias déclaré. Les doublons sont fusionnés car l’accueil de la référence ' +
			'recharge l’utilisateur plusieurs fois — l’accueil complet sera comparé par le scénario `home`.',
		// Home is still a placeholder: the reference fetches the user several
		// times for its dashboard. Collapse duplicates so the login proof is
		// "authenticate once, restore once"; the home scenario will compare the
		// full traffic when M2 lands. A missing call still fails.
		dedupe: true,
		query: 'ignore',
		status: true
	},

	// Applied to every DOM string and API path/query value before comparison.
	masks: [],

	dom: {
		before: [
			{ id: 'document-title', extract: 'title' },
			{
				id: 'heading',
				extract: 'text',
				selectors: {
					reference: '#loginPage .manualLoginForm h1.sectionTitle',
					sveltefin: '#login-title'
				}
			},
			{
				id: 'username-label',
				extract: 'label',
				selectors: {
					reference: '#txtManualName',
					sveltefin: '#login-username'
				}
			},
			{
				id: 'password-label',
				extract: 'label',
				selectors: {
					reference: '#txtManualPassword',
					sveltefin: '#login-password'
				}
			},
			{
				id: 'remember-label',
				extract: 'text',
				selectors: {
					reference: '.manualLoginForm .checkboxContainer span',
					sveltefin: '.remember span'
				}
			},
			{
				id: 'submit-label',
				extract: 'text',
				selectors: {
					reference: '.manualLoginForm button[type="submit"] span',
					sveltefin: 'button.submit'
				}
			}
		],
		after: [{ id: 'hash', extract: 'url' }]
	},

	probes: [
		{ phase: 'before', id: 'heading' },
		{ phase: 'before', id: 'username-label' },
		{ phase: 'before', id: 'password-label' },
		{ phase: 'before', id: 'remember-label' },
		{ phase: 'before', id: 'submit-label' },
		{ phase: 'after', id: 'hash' }
	],

	drivers: {
		reference: {
			homeReady: '#indexPage',
			locators: {
				username: '#txtManualName',
				password: '#txtManualPassword',
				submit: '.manualLoginForm button[type="submit"]'
			},
			async reachLogin(page) {
				// Either the form is already shown (no public users) or the user
				// picker is up and the manual form waits behind `Manual Login`.
				const form = page.locator('#txtManualName');
				await Promise.race([
					form.waitFor({ state: 'visible', timeout: 25_000 }),
					page.locator('.btnManual').waitFor({ state: 'visible', timeout: 25_000 })
				]);
				if (await form.isVisible()) return;

				await page
					.locator('#divUsers .cardContent')
					.first()
					.waitFor({ state: 'attached', timeout: 15_000 })
					.catch(() => {});
				await page.locator('.btnManual').click();
				await page.locator('#txtManualName').waitFor({ state: 'visible', timeout: 10_000 });
			}
		},

		sveltefin: {
			// #19 puis #104 : l'accueil n'est plus le placeholder `#hero-title`
			// mais l'écran de sections. Ce marqueur existe dès l'état squelette.
			homeReady: '[data-testid="home-page"]',
			locators: {
				username: '#login-username',
				password: '#login-password',
				submit: 'button.submit'
			},
			async reachLogin(page) {
				const username = page.locator('#login-username');
				const visible = await username
					.waitFor({ state: 'visible', timeout: 4_000 })
					.then(() => true)
					.catch(() => false);
				if (visible) return;

				const signIn = page.locator('a.state-action');
				await signIn.waitFor({ state: 'visible', timeout: 15_000 });
				await signIn.click();
				await username.waitFor({ state: 'visible', timeout: 10_000 });
			}
		}
	}
};

export default login;
