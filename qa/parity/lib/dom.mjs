// Stable DOM snapshot: only what the scenario declares (heading, labels,
// button texts, hash). No raw markup, no timestamps unless declared dynamic.

function normalizeText(value) {
	return String(value ?? '')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * @param {import('playwright').Page} page
 * @param {Array<{id: string, extract: string, selectors?: Record<string,string>, attribute?: string}>} probes
 * @param {'reference'|'sveltefin'} client
 */
export async function snapshotDom(page, probes, client) {
	const snapshot = {};

	for (const probe of probes) {
		if (probe.extract === 'url') {
			snapshot[probe.id] = new URL(page.url()).hash || '/';
			continue;
		}
		if (probe.extract === 'title') {
			snapshot[probe.id] = await page.title();
			continue;
		}

		const selector = probe.selectors?.[client];
		if (!selector) {
			snapshot[probe.id] = { missing: true, reason: `aucun sélecteur ${client}` };
			continue;
		}

		// `texts` and `count` aggregate several elements: wait for the first one
		// to be visible (the section is painted), then read the whole set. The
		// scenario scopes the selector to visible sections so hidden duplicates
		// never leak into the comparison.
		if (probe.extract === 'texts' || probe.extract === 'count') {
			const all = page.locator(selector);
			try {
				await all.first().waitFor({ state: 'visible', timeout: probe.timeout ?? 5_000 });
			} catch {
				snapshot[probe.id] = { missing: true, selector };
				continue;
			}
			snapshot[probe.id] =
				probe.extract === 'count'
					? await all.count()
					: (await all.allInnerTexts()).map(normalizeText);
			continue;
		}

		const locator = page.locator(selector).first();
		try {
			await locator.waitFor({ state: 'visible', timeout: probe.timeout ?? 5_000 });
		} catch {
			snapshot[probe.id] = { missing: true, selector };
			continue;
		}

		const value = await locator.evaluate(
			(element, spec) => {
				if (spec.extract === 'label') {
					const labels = element.labels;
					if (labels && labels.length > 0) return labels[0].innerText;
					return element.getAttribute('label');
				}
				if (spec.extract === 'value') return element.value ?? null;
				if (spec.extract === 'attribute') return element.getAttribute(spec.attribute);
				return element.innerText ?? element.textContent;
			},
			{ extract: probe.extract, attribute: probe.attribute ?? null }
		);

		snapshot[probe.id] = probe.extract === 'value' ? value : normalizeText(value);
	}

	return snapshot;
}
