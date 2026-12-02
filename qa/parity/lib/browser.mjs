// One scenario, one client, one viewport.
//
// The scenario only describes *what* to do; the driver describes *where* in
// each client the same semantic element lives. Everything that differs between
// jellyfin-web and Sveltefin today (reaching the form, home marker) is confined
// to the driver and reported in README.

import { createTrace } from './trace.mjs';
import { snapshotDom } from './dom.mjs';

const AUTH_PATH = '/Users/AuthenticateByName';

function seedInitScript() {
	return ({ serverId, serverName, address, client }) => {
		if (!localStorage.getItem('jellyfin_credentials')) {
			localStorage.setItem(
				'jellyfin_credentials',
				JSON.stringify({
					Servers: [
						{
							Id: serverId,
							Name: serverName,
							ManualAddress: address,
							LastConnectionMode: 2,
							DateLastAccessed: 1
						}
					]
				})
			);
		}
		if (!localStorage.getItem('_deviceId2')) localStorage.setItem('_deviceId2', `parity-${client}`);
		if (!localStorage.getItem('language')) localStorage.setItem('language', 'fr');
		if (!localStorage.getItem('enableAutoLogin')) localStorage.setItem('enableAutoLogin', 'true');
	};
}

async function waitForHome(page, driver) {
	await page.waitForURL((url) => new URL(url).hash === '#/home', { timeout: 25_000 });
	await page.locator(driver.homeReady).first().waitFor({ state: 'visible', timeout: 20_000 });
}

async function describeLoginFailure(page) {
	const alert = await page
		.locator('[role="alert"], .toast, .dialog')
		.allInnerTexts()
		.catch(() => []);
	const body = await page
		.locator('body')
		.innerText()
		.catch(() => '');
	return `formulaire soumis mais pas d’accueil.\nAlertes: ${JSON.stringify(alert)}\nPage: ${body.slice(0, 600)}`;
}

export async function runClientScenario({
	browser,
	scenario,
	client,
	origin,
	credentials,
	viewport,
	screenshotDir
}) {
	const driver = scenario.drivers[client];
	if (!driver) throw new Error(`scénario ${scenario.id}: pas de driver pour ${client}`);

	const context = await browser.newContext({
		viewport: { width: viewport.width, height: viewport.height },
		locale: 'fr-FR',
		colorScheme: 'dark',
		serviceWorkers: 'block'
	});

	const page = await context.newPage();

	// "No external network" is enforced, not just observed: anything that is
	// not the client's own origin is aborted before leaving the machine. The
	// reference asks for the Google Cast SDK; in headless CI that request is
	// blocked (and reported by the trace), never fulfilled.
	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (!/^https?:$/.test(url.protocol) || url.origin === origin) return route.continue();
		return route.abort('blockedbyclient');
	});

	const consoleErrors = [];
	const pageErrors = [];
	page.on('console', (message) => {
		if (message.type() === 'error') consoleErrors.push(message.text());
	});
	page.on('pageerror', (error) => pageErrors.push(error.message));

	const trace = createTrace(page, { origin });
	const startedAt = Date.now();
	const screenshots = {};
	const dom = {};
	let flowError = null;

	try {
		await page.addInitScript(seedInitScript(), {
			serverId: credentials.serverId,
			serverName: credentials.serverName,
			address: origin,
			client
		});

		await page.goto(`${origin}/web/`, { waitUntil: 'domcontentloaded' });
		await scenario.drivers[client].reachLogin(page);

		dom.before = await snapshotDom(page, scenario.dom.before, client);
		screenshots.before = `${screenshotDir}/${client}-${viewport.name}-before.png`;
		await page.screenshot({ path: screenshots.before });

		await page.locator(driver.locators.username).fill(credentials.username);
		await page.locator(driver.locators.password).fill(credentials.password);

		const authenticated = page
			.waitForResponse((response) => new URL(response.url()).pathname === AUTH_PATH, {
				timeout: 25_000
			})
			.catch(() => null);
		await page.locator(driver.locators.submit).click();

		if (!(await authenticated)) throw new Error(await describeLoginFailure(page));
		await waitForHome(page, driver);

		// Give the home view one paint before the "after" capture.
		await page.waitForTimeout(500);
		dom.after = await snapshotDom(page, scenario.dom.after, client);
		screenshots.after = `${screenshotDir}/${client}-${viewport.name}-after.png`;
		await page.screenshot({ path: screenshots.after });

		// Reload proves the persisted session: both clients fetch the current
		// user again (second entry of the compared sequence, compared by alias).
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForHome(page, driver);
		await page.waitForTimeout(500);

		await trace.settle();
	} catch (error) {
		flowError = error;
		await trace.settle().catch(() => {});
		await page
			.screenshot({ path: `${screenshotDir}/${client}-${viewport.name}-failure.png` })
			.catch(() => {});
	} finally {
		trace.stop();
		await context.close();
	}

	if (flowError) throw flowError;

	return {
		client,
		viewport: viewport.name,
		origin,
		durationMs: Date.now() - startedAt,
		dom,
		trace: trace.entries,
		external: trace.external,
		consoleErrors,
		pageErrors,
		screenshots
	};
}
