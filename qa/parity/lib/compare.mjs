// Deterministic comparison of the two client runs.
//
// The scenario declares what is comparable:
//   api.include  — `"METHOD /path"` entries kept from the full trace
//   api.ordered  — false makes the comparison a multiset (order tolerance)
//   api.query    — 'ignore' | 'keys' | 'exact'
//   api.status   — false drops HTTP status from the key
//   dom          — `[{ phase, id }]`; probes marked `dynamic` are never compared
// `masks` are regexes applied to every string (paths, query values, DOM text)
// so timestamps and volatile ids become `<masked>` on both sides.

export const MASKED = '<masked>';

export function compileMasks(patterns = []) {
	return patterns.map((pattern) => new RegExp(pattern, 'g'));
}

export function applyMasks(value, masks) {
	let out = String(value);
	for (const mask of masks) out = out.replace(mask, MASKED);
	return out;
}

function renderQuery(query, mode, masks) {
	if (mode === 'ignore') return '';
	const keys = Object.keys(query ?? {}).sort();
	if (mode === 'keys') return keys.join('&');

	return keys
		.map((key) => `${key}=${applyMasks(query[key], masks)}`)
		.sort()
		.join('&');
}

function renderApiEntry(entry, sequenceEntry, { queryMode, compareStatus, masks }) {
	const path = sequenceEntry.label ?? applyMasks(entry.path, masks);
	const query = renderQuery(entry.query, queryMode, masks);
	return `${sequenceEntry.method} ${path}${query ? `?${query}` : ''}${compareStatus ? ` → ${entry.status}` : ''}`;
}

function matches(entry, matcher) {
	if (matcher.method && entry.method.toUpperCase() !== matcher.method.toUpperCase()) return false;
	if (typeof matcher.path === 'string') return entry.path === matcher.path;
	if (matcher.path instanceof RegExp) return matcher.path.test(entry.path);
	return true;
}

/**
 * Keep only the trace entries declared by the scenario, in trace order.
 * A matcher may cover two equivalent endpoints (see `login`: the reference
 * reads `/Users/{id}`, Sveltefin `/Users/Me`); its `label` is what gets
 * compared, and the raw traces in the report still show the real paths.
 */
export function selectApi(entries, sequence = []) {
	if (!sequence.length) return entries.map((entry) => ({ entry, matcher: {} }));

	const selected = [];
	for (const entry of entries) {
		const matcher = sequence.find((candidate) => matches(entry, candidate));
		if (matcher) selected.push({ entry, matcher });
	}
	return selected;
}

function collapse(values, dedupe) {
	if (!dedupe) return values;
	return [...new Set(values)];
}

/**
 * @returns {{status: 'pass'|'fail', mismatches: Array<{index:number, expected:string|null, actual:string|null}>, reference: string[], sveltefin: string[], tolerances: object}}
 */
export function compareApi({ reference, sveltefin, api = {}, masks = [] }) {
	const options = {
		queryMode: api.query ?? 'keys',
		compareStatus: api.status !== false,
		masks
	};
	const sequence = api.sequence ?? [];
	const left = collapse(
		selectApi(reference, sequence).map(({ entry, matcher }) =>
			renderApiEntry(entry, matcher, options)
		),
		api.dedupe
	);
	const right = collapse(
		selectApi(sveltefin, sequence).map(({ entry, matcher }) =>
			renderApiEntry(entry, matcher, options)
		),
		api.dedupe
	);

	const ordered = api.ordered !== false;
	const leftOrdered = ordered ? left : [...left].sort();
	const rightOrdered = ordered ? right : [...right].sort();

	const mismatches = [];
	const length = Math.max(leftOrdered.length, rightOrdered.length);
	for (let index = 0; index < length; index += 1) {
		if (leftOrdered[index] !== rightOrdered[index]) {
			mismatches.push({
				index,
				expected: leftOrdered[index] ?? null,
				actual: rightOrdered[index] ?? null
			});
		}
	}

	return {
		status: mismatches.length === 0 ? 'pass' : 'fail',
		sequence: sequence.map((matcher) => `${matcher.method} ${matcher.label ?? matcher.path}`),
		tolerances: {
			ordered,
			dedupe: Boolean(api.dedupe),
			query: options.queryMode,
			status: options.compareStatus,
			masks: masks.map((mask) => mask.source)
		},
		reference: left,
		sveltefin: right,
		mismatches
	};
}

export function compareDom({ reference, sveltefin, probes, masks = [] }) {
	const byId = new Map(probes.map((probe) => [`${probe.phase}:${probe.id}`, probe]));
	const mismatches = [];
	const rows = [];

	for (const probe of byId.values()) {
		if (probe.dynamic) continue;
		const left = reference[probe.phase]?.[probe.id];
		const right = sveltefin[probe.phase]?.[probe.id];
		const leftText =
			left === undefined
				? '<absent>'
				: applyMasks(typeof left === 'object' ? JSON.stringify(left) : left, masks);
		const rightText =
			right === undefined
				? '<absent>'
				: applyMasks(typeof right === 'object' ? JSON.stringify(right) : right, masks);
		rows.push({ phase: probe.phase, id: probe.id, reference: leftText, sveltefin: rightText });
		if (leftText !== rightText) {
			mismatches.push({ phase: probe.phase, id: probe.id, expected: leftText, actual: rightText });
		}
	}

	return {
		status: mismatches.length === 0 ? 'pass' : 'fail',
		tolerances: { masks: masks.map((mask) => mask.source) },
		rows,
		mismatches
	};
}

/** Human-readable one-liner for the console and the Markdown report. */
export function describeApiMismatch(mismatch) {
	return `appel #${mismatch.index}: attendu ${mismatch.expected ?? '(rien)'} / obtenu ${mismatch.actual ?? '(rien)'}`;
}

export function describeDomMismatch(mismatch) {
	return `${mismatch.phase}.${mismatch.id}: référence ${JSON.stringify(mismatch.expected)} / sveltefin ${JSON.stringify(mismatch.actual)}`;
}
