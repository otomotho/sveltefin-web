// Mechanical visual rules, executed on the live page inside the pinned
// Playwright image (#123).
//
// Every rule returns one failure entry shaped as
// `{ rule, label, message }` where `message` is the `attendu … / constaté …`
// half of the stdout line. Nothing here mutates the captured screenshot: the
// caller screenshots and dumps the DOM first, then runs the audit. The
// `--selftest-rule` mutations are applied at this point too, precisely so the
// pixel diff stays at 0 while one rule goes red.
//
// Selectors come from `screen.rules` (declared in qa/visual/screens/*.mjs):
//
//   rules: {
//     column: { header: '.header-inner', blocks: '[data-testid="home-page"] > *' },
//     contrast: [{ name: 'titre', selector: '.section-title' }, …],
//     truncate: { allow: ['.card-parent'] }   // in addition to [data-allow-truncate]
//   }

// Important: functions passed to `page.evaluate` are serialized by source. They
// cannot close over this module's scope, so every helper used *inside* them
// must be declared inside the evaluated function.

/**
 * Apply the temporary mutation that proves one rule fails. Runs after the
 * screenshot and the DOM dump, so it can never move a baseline pixel.
 */
export function applySelftest({ rule, config = {} }) {
	const isVisible = (element) => {
		const style = getComputedStyle(element);
		if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
		const box = element.getBoundingClientRect();
		return box.width > 1 && box.height > 1;
	};
	const describe = (element) => {
		if (!element) return 'aucun élément';
		const testid = element.getAttribute?.('data-testid');
		const cls = [...(element.classList ?? [])][0];
		return `${element.tagName.toLowerCase()}${testid ? `[data-testid="${testid}"]` : cls ? `.${cls}` : ''}`;
	};
	const firstVisible = (selector, fallback = 'body') => {
		const matches = [...document.querySelectorAll(selector)];
		return matches.find(isVisible) ?? matches[0] ?? document.querySelector(fallback) ?? document.body;
	};

	if (rule === 'column') {
		const block = firstVisible(config.column?.blocks ?? 'main > *', 'h1');
		block.style.marginLeft = '8px';
		return describe(block);
	}

	if (rule === 'truncate') {
		const title = firstVisible('h1, h2, h3', 'p');
		title.style.whiteSpace = 'nowrap';
		title.textContent = `${title.textContent.trim()} ${'un titre volontairement long '.repeat(10)}`;
		return describe(title);
	}

	if (rule === 'overflow') {
		const block = document.createElement('div');
		block.id = '__visual_overflow_probe';
		block.style.cssText =
			'position:absolute;top:0;left:0;width:120vw;height:4px;pointer-events:none';
		block.textContent = 'débordement de preuve (120 %)';
		document.body.appendChild(block);
		return describe(block);
	}

	if (rule === 'focus') {
		const style = document.createElement('style');
		style.id = '__visual_focus_probe';
		style.textContent = '*:focus, *:focus-visible { outline: none !important; }';
		document.head.appendChild(style);
		return 'outline: none sur tous les éléments';
	}

	if (rule === 'contrast') {
		const selector = config.contrast?.[0]?.selector ?? 'h1, h2, p';
		const element = firstVisible(selector, 'h1');
		element.style.color = '#9a9a9a';
		element.style.backgroundColor = '#e0e0e0';
		return describe(element);
	}

	throw new Error(`mutation de preuve inconnue : ${rule}`);
}

/**
 * Collect column, truncation, overflow and contrast on the live DOM. Focus is
 * collected separately by `focusProbe` because it needs a real Tab keystroke
 * (a programmatic `.focus()` does not reliably match `:focus-visible`).
 */
export function collectRules({ config = {} } = {}) {
	const labels = { column: 'colonne', truncate: 'troncature', overflow: 'débordement', focus: 'focus', contrast: 'contraste' };
	const failure = (rule, message) => ({ rule, label: labels[rule] ?? rule, message });
	const failures = [];
	const checks = [];

	const isVisible = (element) => {
		const style = getComputedStyle(element);
		if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
		const box = element.getBoundingClientRect();
		return box.width > 1 && box.height > 1;
	};
	const describe = (element) => {
		if (!element) return 'aucun élément';
		const testid = element.getAttribute?.('data-testid');
		const cls = [...(element.classList ?? [])][0];
		const suffix = testid ? `[data-testid="${testid}"]` : cls ? `.${cls}` : '';
		return `${element.tagName.toLowerCase()}${suffix}`;
	};
	const roundPx = (value) => `${Math.round(value * 10) / 10}px`;
	const contentLeft = (element) => {
		const style = getComputedStyle(element);
		return (
			element.getBoundingClientRect().left +
			(Number.parseFloat(style.borderLeftWidth) || 0) +
			(Number.parseFloat(style.paddingLeft) || 0)
		);
	};

	// 1. Content column: every main block starts on the header's content edge.
	const column = config.column;
	if (!column?.header || !column?.blocks) {
		failures.push(failure('column', 'attendu une configuration column {header, blocks} / constaté absente'));
		checks.push({ rule: 'column', status: 'error', checked: 0 });
	} else {
		const header = [...document.querySelectorAll(column.header)].find(isVisible);
		if (!header) {
			failures.push(
				failure('column', `attendu un header visible (${column.header}) / constaté aucun élément`)
			);
			checks.push({ rule: 'column', status: 'fail', checked: 0 });
		} else {
			const expected = contentLeft(header);
			const blocks = [...document.querySelectorAll(column.blocks)].filter(isVisible);
			let checked = 0;
			if (blocks.length === 0) {
				failures.push(
					failure(
						'column',
						`attendu au moins un bloc visible (${column.blocks}) / constaté aucun`
					)
				);
			}
			for (const block of blocks) {
				checked += 1;
				const actual = block.getBoundingClientRect().left;
				if (Math.abs(actual - expected) > 1) {
					failures.push(
						failure(
							'column',
							`attendu ${roundPx(expected)} (bord gauche du header) / constaté ${roundPx(actual)} (${describe(block)})`
						)
					);
				}
			}
			checks.push({
				rule: 'column',
				status: failures.some((entry) => entry.rule === 'column') ? 'fail' : 'pass',
				checked
			});
		}
	}

	// 2. Truncation: no visible text box has content wider than its box.
	//    `data-allow-truncate` is the canonical exemption (source-owned
	//    elements); `config.truncate.allow` covers elements the gate does not own.
	const allowList = ['[data-allow-truncate]', ...(config.truncate?.allow ?? [])];
	const allowed = allowList.join(',');
	const skippedTags = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SCRIPT', 'STYLE', 'NOSCRIPT']);
	let truncated = 0;
	let truncateChecked = 0;
	for (const element of document.querySelectorAll('body *')) {
		if (!(element instanceof HTMLElement)) continue;
		if (skippedTags.has(element.tagName)) continue;
		if (allowed && element.closest(allowed)) continue;
		if (!isVisible(element)) continue;
		const hasOwnText = [...element.childNodes].some(
			(node) => node.nodeType === 3 && node.textContent.trim().length > 0
		);
		if (!hasOwnText) continue;
		truncateChecked += 1;
		const client = element.clientWidth;
		const scroll = element.scrollWidth;
		// Inline boxes report 0/0; they cannot hide text, so they are not a
		// truncation risk (their parent block is the one measured).
		if (client === 0 && scroll === 0) continue;
		if (scroll > client + 1) {
			truncated += 1;
			failures.push(
				failure(
					'truncate',
					`attendu scrollWidth ≤ clientWidth + 1 / constaté ${scroll} > ${client + 1} (${describe(element)})`
				)
			);
		}
	}
	checks.push({
		rule: 'truncate',
		status: truncated ? 'fail' : 'pass',
		checked: truncateChecked
	});

	// 3. Overflow: the document itself never scrolls horizontally.
	const scrolling = document.scrollingElement;
	const scrollWidth = scrolling?.scrollWidth ?? 0;
	const innerWidth = window.innerWidth;
	if (scrollWidth > innerWidth) {
		failures.push(
			failure('overflow', `attendu scrollWidth ≤ ${innerWidth}px / constaté ${scrollWidth}px`)
		);
	}
	checks.push({ rule: 'overflow', status: scrollWidth > innerWidth ? 'fail' : 'pass', checked: 1 });

	// 4. Contrast on the declared text/background pairs, from resolved colors.
	const parseColor = (value) => {
		const match = /^rgba?\(([^)]+)\)$/.exec(String(value).trim());
		if (!match) return null;
		const parts = match[1]
			.split(/[ ,/]+/)
			.filter(Boolean)
			.map((part) => Number.parseFloat(part));
		const [r, g, b, a = 1] = parts;
		if ([r, g, b].some((channel) => Number.isNaN(channel))) return null;
		return { r, g, b, a: Number.isNaN(a) ? 1 : a };
	};
	const over = (foreground, background) => ({
		r: foreground.r * foreground.a + background.r * (1 - foreground.a),
		g: foreground.g * foreground.a + background.g * (1 - foreground.a),
		b: foreground.b * foreground.a + background.b * (1 - foreground.a),
		a: 1
	});
	const backgroundOf = (element) => {
		const chain = [];
		for (let node = element; node; node = node.parentElement) chain.push(node);
		chain.reverse();
		let background = { r: 255, g: 255, b: 255, a: 1 };
		for (const node of chain) {
			const color = parseColor(getComputedStyle(node).backgroundColor);
			if (color && color.a > 0) background = over(color, background);
		}
		return background;
	};
	const channel = (value) => {
		const normalized = value / 255;
		return normalized <= 0.04045
			? normalized / 12.92
			: ((normalized + 0.055) / 1.055) ** 2.4;
	};
	const luminance = (color) =>
		0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
	const ratioOf = (foreground, background) => {
		const light = Math.max(luminance(foreground), luminance(background));
		const dark = Math.min(luminance(foreground), luminance(background));
		return (light + 0.05) / (dark + 0.05);
	};
	const hex = (color) =>
		`#${[color.r, color.g, color.b]
			.map((value) => Math.round(value).toString(16).padStart(2, '0'))
			.join('')}`;

	const pairs = Array.isArray(config.contrast) ? config.contrast : [];
	let contrastChecked = 0;
	let contrastFailed = 0;
	for (const pair of pairs) {
		if (!pair?.selector) continue;
		const elements = [...document.querySelectorAll(pair.selector)]
			.filter(isVisible)
			.slice(0, 4);
		for (const element of elements) {
			const text = element.textContent.trim();
			if (!text) continue;
			const computed = getComputedStyle(element);
			const foreground = parseColor(computed.color);
			if (!foreground) continue;
			const background = backgroundOf(element);
			const resolved = over(foreground, background);
			const ratio = ratioOf(resolved, background);
			contrastChecked += 1;
			if (ratio < 4.5) {
				contrastFailed += 1;
				failures.push(
					failure(
						'contrast',
						`attendu ratio ≥ 4,5:1 (${pair.name ?? 'texte'} : ${describe(element)}) / constaté ${ratio.toFixed(2)}:1 (${hex(resolved)} sur ${hex(background)})`
					)
				);
			}
		}
	}
	// A view with visible text but zero matched pair is a configuration hole,
	// not a pass: never let a typo in a selector silently green-light contrast.
	if (pairs.length === 0) {
		failures.push(failure('contrast', 'attendu une liste contrast[{name, selector}] / constaté absente'));
	} else if (contrastChecked === 0) {
		// The skip-link is focusable but translated off-screen: it must not make
		// an empty skeleton look like a page with text to check.
		const inViewport = (element) => {
			const box = element.getBoundingClientRect();
			return (
				box.width > 1 &&
				box.height > 1 &&
				box.bottom > 0 &&
				box.top < window.innerHeight &&
				box.right > 0 &&
				box.left < window.innerWidth
			);
		};
		const hasVisibleText = [
			...document.querySelectorAll('main h1, main h2, main h3, main p, main label, main a, main button')
		].some((element) => inViewport(element) && element.textContent.trim());
		if (hasVisibleText) {
			failures.push(
				failure(
					'contrast',
					`attendu au moins une paire visible (${pairs.map((pair) => pair.selector).join(', ')}) / constaté aucune cible`
				)
			);
		}
	}
	checks.push({
		rule: 'contrast',
		status: contrastFailed ? 'fail' : 'pass',
		checked: contrastChecked
	});

	return { failures, checks };
}

/**
 * Install a keyboard-visible anchor, then let the caller press Tab and read the
 * resulting focus ring. The anchor guarantees sequential navigation starts at
 * the top of the document whatever the captured state left focused.
 */
export function installFocusAnchor() {
	const anchor = document.createElement('button');
	anchor.type = 'button';
	anchor.id = '__visual_focus_anchor';
	anchor.textContent = 'ancre de focus';
	anchor.style.cssText =
		'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;padding:0;border:0;';
	document.body.prepend(anchor);
	anchor.focus();
	return true;
}

/** Read the outline of the element Tab landed on, then remove the anchor. */
export function focusProbe() {
	const anchor = document.getElementById('__visual_focus_anchor');
	const active = document.activeElement;
	const result = { anchor: Boolean(anchor), active: active?.tagName?.toLowerCase() ?? null };
	const describe = (element) => {
		if (!element) return 'aucun élément';
		const testid = element.getAttribute?.('data-testid');
		const cls = [...(element.classList ?? [])][0];
		const suffix = testid ? `[data-testid="${testid}"]` : cls ? `.${cls}` : '';
		return `${element.tagName.toLowerCase()}${suffix}`;
	};
	result.description = describe(active);
	anchor?.remove();

	if (!active || active === anchor || active === document.body || active === document.documentElement) {
		return {
			...result,
			ok: false,
			message: 'attendu un élément focusable / constaté aucun élément actif'
		};
	}

	const style = getComputedStyle(active);
	const outlineColor = style.outlineColor;
	const colorMatch = /rgba?\(([^)]+)\)/.exec(outlineColor);
	const alpha = colorMatch
		? Number.parseFloat(colorMatch[1].split(/[ ,/]+/).filter(Boolean)[3] ?? '1')
		: 1;
	const width = Number.parseFloat(style.outlineWidth) || 0;
	const visible =
		style.outlineStyle !== 'none' && width > 0 && (Number.isNaN(alpha) ? true : alpha > 0);
	const outline = `${style.outlineStyle} ${style.outlineWidth} ${outlineColor}`;

	return {
		...result,
		ok: visible,
		outline,
		message: visible
			? ''
			: `attendu outline non nul sur « ${result.description} » / constaté outline: ${outline}`
	};
}
