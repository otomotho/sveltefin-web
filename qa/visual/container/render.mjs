#!/usr/bin/env node
// Rendering and comparison, executed INSIDE the pinned Playwright image.
//
// It talks to the Sveltefin build served by nginx on the Docker host
// (`VISUAL_ORIGIN`), captures every declared view at a fixed viewport, dumps
// the rendered DOM, and compares each capture with its committed baseline.
//
// Image comparison runs in Chromium (canvas `getImageData`) so the whole gate
// stays inside one pinned environment and adds no dependency. The host
// orchestrator only validates the dumped DOM and writes the report.

import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { DIFF } from '../config.mjs';
import { activeScreens, getScreen } from '../screens/index.mjs';
import { parseRuleList } from '../lib/rules.mjs';
import { applySelftest, collectRules, focusProbe, installFocusAnchor } from './audit.mjs';

const origin = process.env.VISUAL_ORIGIN;
const outDir = process.env.VISUAL_OUT;
const baselineDir = process.env.VISUAL_BASELINE_DIR;
const idsPath = process.env.VISUAL_IDS;
const updateBaselines = process.env.VISUAL_UPDATE_BASELINES === '1';
// `--selftest-rule` mutations prove a rule discriminates; they run after the
// screenshot so the diff stays at 0 and only the rule verdict changes.
const selftestRules = parseRuleList(process.env.VISUAL_SELFTEST_RULES ?? '');

if (!origin || !outDir || !baselineDir || !idsPath) {
	console.error(
		'Variables requises : VISUAL_ORIGIN, VISUAL_OUT, VISUAL_BASELINE_DIR, VISUAL_IDS'
	);
	process.exit(2);
}

const ids = JSON.parse(await readFile(idsPath, 'utf8'));

function selectedScreens() {
	const wanted = (process.env.VISUAL_SCREENS ?? '')
		.split(',')
		.map((value) => value.trim())
		.filter(Boolean);
	const screens = wanted.length ? wanted.map(getScreen) : activeScreens();
	for (const screen of screens) {
		if (screen.status !== 'active') {
			throw new Error(`écran « ${screen.id} » non actif : ${screen.reason}`);
		}
	}
	return screens;
}

function selectedViews(screen) {
	const wanted = (process.env.VISUAL_VIEWS ?? '')
		.split(',')
		.map((value) => value.trim())
		.filter(Boolean);
	if (!wanted.length) return screen.views;
	const views = screen.views.filter((view) => wanted.includes(view.name));
	if (views.length !== wanted.length) {
		const known = screen.views.map((view) => view.name).join(', ');
		throw new Error(`vue inconnue pour ${screen.id} (connues : ${known})`);
	}
	return views;
}

// Seeded before the first script runs. It mirrors what qa/parity seeds for the
// login scenario: a known server and a device id, no token (we are logged out).
function seedInitScript() {
	return ({ serverId, serverName, address }) => {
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
		localStorage.setItem('_deviceId2', 'visual-qa');
		localStorage.setItem('language', 'fr');
	};
}

function isExpected(message, patterns = []) {
	return patterns.some((pattern) => pattern.test(message.text ?? ''));
}

function escapeXml(value) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

// Same artwork generator as the media-grid e2e (tests/e2e/media-grid.ts): the
// hue comes from the item id hash, the label is a simple short id. Nothing here
// depends on the fixture artwork, its palette or the provisioning, so changing
// a poster on the server cannot move a baseline pixel.
function svgArtwork(itemId) {
	const digest = createHash('sha256').update(itemId).digest();
	const hue = (((digest[0] ?? 0) << 8) | (digest[1] ?? 0)) % 360;
	const label = escapeXml(itemId.slice(0, 8).toUpperCase());

	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
		<defs>
			<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="hsl(${hue} 68% 18%)"/>
				<stop offset="1" stop-color="hsl(${(hue + 32) % 360} 58% 68%)"/>
			</linearGradient>
		</defs>
		<rect width="240" height="360" fill="url(#bg)"/>
		<path d="M0 360 L240 0 L240 108 L0 360 Z" fill="hsl(${(hue + 180) % 360} 62% 92%)" opacity="0.55"/>
		<text x="120" y="190" text-anchor="middle" font-family="ui-monospace, monospace" font-size="28" font-weight="700" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${label}</text>
	</svg>`;
}

// All item images are served here, never by Jellyfin: posters, backdrops, the
// random library tile artwork and the frames extracted from videos at scan
// time. The response is deterministic per item id, so no capture can depend on
// fixture content or on a cold-server scan.
function isItemImage(url) {
	return /\/Items\/[^/]+\/Images\//.test(url.pathname);
}

function itemIdOf(url) {
	return /\/Items\/([^/]+)\/Images\//.exec(url.pathname)?.[1] ?? 'unknown';
}

async function settle(page, state) {
	await page.evaluate(() => document.fonts?.ready).catch(() => {});
	if (state !== 'chargement') {
		await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
	}
	await page.evaluate(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))
			)
	);
	await page.waitForTimeout(120);
}

async function auditView(page, screen) {
	const config = screen.rules ?? {};
	const applied = [];
	for (const rule of selftestRules) {
		const target = await page.evaluate(applySelftest, { rule, config });
		applied.push({ rule, target });
	}

	const { failures, checks } = await page.evaluate(collectRules, { config });

	// Focus needs a real keystroke: a programmatic `.focus()` does not reliably
	// match `:focus-visible`. The anchor makes sequential navigation start at
	// the top of the document whatever state the captured view left focused.
	await page.evaluate(installFocusAnchor);
	await page.keyboard.press('Tab');
	const focus = await page.evaluate(focusProbe);
	checks.push({ rule: 'focus', status: focus.ok ? 'pass' : 'fail', checked: 1 });
	if (!focus.ok) failures.push({ rule: 'focus', label: 'focus', message: focus.message });

	return { failures, checks, selftest: applied };
}

async function renderView(browser, screen, view) {
	const result = {
		screen: screen.id,
		title: screen.title,
		view: view.name,
		state: view.state,
		viewport: { width: view.viewport.width, height: view.viewport.height },
		screenshot: `current/${screen.id}/${view.name}.png`,
		dom: `dom/${screen.id}/${view.name}.html`,
		consoleErrors: [],
		pageErrors: [],
		unexpectedConsoleErrors: [],
		rules: null,
		error: null,
		comparison: null
	};

	const context = await browser.newContext({
		viewport: { width: view.viewport.width, height: view.viewport.height },
		deviceScaleFactor: 1,
		locale: 'fr-FR',
		timezoneId: 'Europe/Brussels',
		colorScheme: 'dark',
		reducedMotion: 'reduce',
		serviceWorkers: 'block'
	});

	try {
		// No external network: anything not on the client origin is aborted.
		await context.route('**/*', (route) => {
			const url = new URL(route.request().url());
			if (!/^https?:$/.test(url.protocol) || url.origin === origin) return route.continue();
			return route.abort('blockedbyclient');
		});

		// Registered after the catch-all (Playwright runs the most recent route
		// first) and before any screen route: item images are always synthetic.
		await context.route(
			(url) => isItemImage(url),
			(route) =>
				route.fulfill({
					status: 200,
					contentType: 'image/svg+xml',
					body: svgArtwork(itemIdOf(new URL(route.request().url())))
				})
		);

		const page = await context.newPage();
		page.on('console', (message) => {
			if (message.type() !== 'error') return;
			// A resource error carries the failing URL in its location: without
			// it, « Failed to load resource » is unactionable in the CI log.
			const url = message.location()?.url ?? '';
			const text = url && !message.text().includes(url) ? `${message.text()} (${url})` : message.text();
			const entry = { type: message.type(), text };
			result.consoleErrors.push(entry);
			if (!isExpected(entry, screen.expectedConsole?.[view.state])) {
				result.unexpectedConsoleErrors.push(entry.text);
			}
		});
		page.on('pageerror', (error) => result.pageErrors.push(error.message));

		await page.addInitScript(seedInitScript(), {
			serverId: ids.server.id,
			serverName: ids.server.name || 'Sveltefin QA',
			address: origin
		});

		await screen.prepare?.(page, { origin, ids, state: view.state });
		await screen.before?.[view.state]?.(page, { origin, ids });
		await screen.open(page, { origin, ids });
		const act = screen.states[view.state];
		if (!act) throw new Error(`état inconnu : ${view.state}`);
		await act(page, { origin, ids, state: view.state });

		const masks = screen.masks?.[view.state] ?? [];
		if (masks.length) {
			await page.addStyleTag({
				content: `${masks.join(',')}{visibility:hidden !important}`
			});
		}
		// Freeze animation and transitions in the capture itself, without
		// changing layout: same geometry, no in-flight paint.
		await page.addStyleTag({
			content:
				'*, *::before, *::after { animation: none !important; transition: none !important; }'
		});

		await settle(page, view.state);

		const screenshotPath = join(outDir, result.screenshot);
		mkdirSync(dirname(screenshotPath), { recursive: true });
		await page.screenshot({
			path: screenshotPath,
			animations: 'disabled',
			caret: 'hide',
			scale: 'css'
		});

		const domPath = join(outDir, result.dom);
		mkdirSync(dirname(domPath), { recursive: true });
		// Diagnostic only (--selftest-invalid-dom): mutate the live DOM so the
		// negative proof shows html-validate failing on the *rendered* document.
		// The screenshot is already taken, so the diff stays at 0 and the verdict
		// isolates the HTML rule.
		if (process.env.VISUAL_SELFTEST_INVALID_DOM === '1') {
			await page.evaluate(() => {
				const paragraph = document.querySelector('.server-line');
				if (!paragraph) return;
				const defect = document.createElement('div');
				defect.hidden = true;
				defect.textContent = 'défaut html-validate (preuve négative #82)';
				paragraph.appendChild(defect);
			});
		}
		// The image URLs carry the session token in `api_key` (an <img> cannot
		// send the X-Emby-Token header). Artifacts are shared: mask it, exactly
		// like the parity trace does.
		const rendered = await page.content();
		await writeFile(
			domPath,
			rendered.replace(/([?&]api_key=)[^&"']+/g, '$1<masked>'),
			'utf8'
		);

		// Mechanical rules run last: the screenshot and the DOM dump are already
		// written, so neither a selftest mutation nor a focus change can alter
		// the baseline comparison or html-validate.
		result.rules = await auditView(page, screen);
	} catch (error) {
		result.error = String(error?.stack || error?.message || error);
	} finally {
		await context.close().catch(() => {});
	}

	return result;
}

async function compareImages(page, baselineBase64, currentBase64) {
	return page.evaluate(
		async ({ baseline, current, channelThreshold }) => {
			const load = async (base64) => {
				const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
				return createImageBitmap(blob);
			};
			const draw = (image) => {
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const context = canvas.getContext('2d', { willReadFrequently: true });
				context.drawImage(image, 0, 0);
				return { canvas, context, data: context.getImageData(0, 0, image.width, image.height) };
			};

			const before = await load(baseline);
			const after = await load(current);
			if (before.width !== after.width || before.height !== after.height) {
				return {
					dimensions: `${after.width}x${after.height} ≠ ${before.width}x${before.height}`,
					changed: after.width * after.height,
					total: after.width * after.height,
					ratio: 1,
					diff: null
				};
			}

			const a = draw(before);
			const b = draw(after);
			const width = before.width;
			const height = before.height;
			const total = width * height;
			const diff = a.context.createImageData(width, height);
			diff.data.set(a.data.data);
			let changed = 0;

			for (let index = 0; index < total * 4; index += 4) {
				const delta = Math.max(
					Math.abs(a.data.data[index] - b.data.data[index]),
					Math.abs(a.data.data[index + 1] - b.data.data[index + 1]),
					Math.abs(a.data.data[index + 2] - b.data.data[index + 2]),
					Math.abs(a.data.data[index + 3] - b.data.data[index + 3])
				);
				if (delta > channelThreshold) {
					changed += 1;
					diff.data[index] = 255;
					diff.data[index + 1] = 24;
					diff.data[index + 2] = 24;
					diff.data[index + 3] = 255;
				}
			}

			const diffCanvas = document.createElement('canvas');
			diffCanvas.width = width;
			diffCanvas.height = height;
			diffCanvas.getContext('2d').putImageData(diff, 0, 0);

			return {
				dimensions: null,
				changed,
				total,
				ratio: total === 0 ? 0 : changed / total,
				diff: changed > 0 ? diffCanvas.toDataURL('image/png') : null
			};
		},
		{ baseline: baselineBase64, current: currentBase64, channelThreshold: DIFF.channelThreshold }
	);
}

function writeDiffFile(view, dataUrl) {
	if (!dataUrl) return null;
	const relative = `diff/${view.screen}/${view.view}.png`;
	const absolute = join(outDir, relative);
	mkdirSync(dirname(absolute), { recursive: true });
	const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
	writeFileSync(absolute, Buffer.from(base64, 'base64'));
	return relative;
}

async function compareAll(browser, views) {
	const page = await browser.newPage();
	await page.setContent('<!DOCTYPE html><html><body></body></html>');
	const allowed = (total) => Math.max(DIFF.maxDiffPixels, Math.ceil(total * DIFF.maxDiffRatio));

	for (const view of views) {
		if (view.error) {
			view.comparison = { status: 'error', message: view.error };
			continue;
		}

		const currentPath = join(outDir, view.screenshot);
		const baselinePath = join(baselineDir, view.screen, `${view.view}.png`);

		if (!existsSync(baselinePath)) {
			if (updateBaselines) {
				const newPath = join(outDir, 'new-baselines', view.screen, `${view.view}.png`);
				mkdirSync(dirname(newPath), { recursive: true });
				copyFileSync(currentPath, newPath);
				view.comparison = { status: 'created', changed: 0, total: 0, ratio: 0 };
			} else {
				view.comparison = {
					status: 'missing',
					message:
						`baseline absente : qa/visual/baselines/${view.screen}/${view.view}.png\n` +
						`lancer : node qa/visual/run.mjs --screen ${view.screen} --view ${view.view} ` +
						'--update-baselines --reason "<justification>"'
				};
			}
			continue;
		}

		const stats = await compareImages(
			page,
			(await readFile(baselinePath)).toString('base64'),
			(await readFile(currentPath)).toString('base64')
		);
		const tolerance = allowed(stats.total);
		const pass = !stats.dimensions && stats.changed <= tolerance;
		view.comparison = {
			status: updateBaselines ? 'updated' : pass ? 'pass' : 'fail',
			changed: stats.changed,
			total: stats.total,
			ratio: stats.ratio,
			allowed: tolerance,
			dimensions: stats.dimensions,
			diff: writeDiffFile(view, stats.diff)
		};

		if (updateBaselines) {
			const newPath = join(outDir, 'new-baselines', view.screen, `${view.view}.png`);
			mkdirSync(dirname(newPath), { recursive: true });
			copyFileSync(currentPath, newPath);
		}
	}

	await page.close();
}

async function main() {
	const screens = selectedScreens();
	const views = [];
	for (const screen of screens) {
		for (const view of selectedViews(screen)) views.push({ screen, view });
	}

	const browser = await chromium.launch({
		headless: true,
		args: ['--no-sandbox', '--disable-lcd-text', '--font-render-hinting=none']
	});

	const results = [];
	try {
		for (const { screen, view } of views) {
			console.log(`[visual] rendu ${screen.id}/${view.name}`);
			results.push(await renderView(browser, screen, view));
		}
		await compareAll(browser, results);
	} finally {
		await browser.close().catch(() => {});
	}

	const payload = {
		origin,
		generatedAt: new Date().toISOString(),
		diff: DIFF,
		updateBaselines,
		screens: screens.map((screen) => ({
			id: screen.id,
			title: screen.title,
			views: results.filter((result) => result.screen === screen.id)
		}))
	};
	await writeFile(join(outDir, 'results.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

	const failed = results.some(
		(result) => result.error || !['pass', 'created', 'updated'].includes(result.comparison?.status)
	);
	console.log(
		`[visual] ${results.length} vue(s) rendue(s) — ${failed ? 'échec de comparaison' : 'comparaison OK'}`
	);
	process.exitCode = 0;
}

try {
	await main();
} catch (error) {
	console.error(`[visual] ERREUR: ${error.stack || error.message}`);
	process.exitCode = 1;
}
