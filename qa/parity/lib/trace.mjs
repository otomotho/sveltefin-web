// Playwright network trace for one client flow.
//
// Records what the harness needs to compare: method, path, query and status.
// Never records headers or bodies, so no token or password can leak into an
// artifact. Static assets served by the client's own static server are dropped
// (they are build artefacts, not API behaviour) and requests to any origin
// other than the client origin are reported as `external` — a hard failure.

const SENSITIVE_QUERY = /token|api[_-]?key|password|secret/i;
const STATIC_EXTENSION =
	/\.(?:js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|flac|wasm|json)(?:$|\?)/i;

function redactQuery(query) {
	const out = {};
	for (const [key, value] of Object.entries(query)) {
		if (SENSITIVE_QUERY.test(key)) {
			out[key] = '<redacted>';
			continue;
		}
		out[key] = value;
	}
	return out;
}

function isStaticRequest(url) {
	// Media/image streaming is not API behaviour and would keep the trace
	// waiting on slow thumbnails; only JSON endpoints are compared.
	if (/\/(?:Images|Videos|Audio)\//.test(url.pathname)) return true;
	return STATIC_EXTENSION.test(url.pathname) || url.pathname.startsWith('/web/');
}

export function createTrace(page, { origin }) {
	const entries = [];
	const external = [];
	const pending = new Map();
	let seq = 0;

	const onRequest = (request) => {
		const url = new URL(request.url());
		if (!/^https?:$/.test(url.protocol)) return;

		if (url.origin !== origin) {
			external.push({ method: request.method(), url: request.url() });
			return;
		}
		if (isStaticRequest(url)) return;

		const entry = {
			seq: seq++,
			method: request.method().toUpperCase(),
			path: url.pathname,
			query: redactQuery(Object.fromEntries(url.searchParams.entries())),
			status: null
		};
		entries.push(entry);
		pending.set(request, entry);
	};

	const onResponse = (response) => {
		const entry = pending.get(response.request());
		if (entry) entry.status = response.status();
	};

	const onFailed = (request) => {
		const entry = pending.get(request);
		if (entry && entry.status === null) entry.status = null;
	};

	page.on('request', onRequest);
	page.on('response', onResponse);
	page.on('requestfailed', onFailed);

	return {
		entries,
		external,
		async settle(quietMs = 200, maxMs = 2_000) {
			// Let in-flight responses land; never waits on a hung socket forever.
			const deadline = Date.now() + maxMs;
			let seen = -1;
			let stableSince = Date.now();
			while (Date.now() < deadline) {
				if (entries.length !== seen) {
					seen = entries.length;
					stableSince = Date.now();
				} else if (
					Date.now() - stableSince >= quietMs &&
					![...pending.values()].some((e) => e.status === null)
				) {
					break;
				}
				await page.waitForTimeout(100);
			}
		},
		stop() {
			page.off('request', onRequest);
			page.off('response', onResponse);
			page.off('requestfailed', onFailed);
		}
	};
}
