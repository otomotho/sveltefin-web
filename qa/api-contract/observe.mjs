// Observing HTTP proxy for the API contract suite.
//
// It is NOT a mock: every request is forwarded untouched to the real disposable
// Jellyfin behind the SSH tunnel. The proxy only records what left our client
// (method, path, query, headers, body) so the suite can assert the exact shape
// of the request, not just the resulting DTO.

import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';

function queryObject(url) {
	/** @type {Record<string, string | string[]>} */
	const query = {};
	for (const [key, value] of url.searchParams) {
		const current = query[key];
		if (current === undefined) query[key] = value;
		else if (Array.isArray(current)) current.push(value);
		else query[key] = [current, value];
	}
	return query;
}

function decodeBody(buffer, headers) {
	const type = String(headers['content-type'] ?? '').split(';')[0].trim();
	if (!buffer.length) return undefined;
	if (type === 'application/json' || type.endsWith('+json')) {
		try {
			return JSON.parse(buffer.toString('utf8'));
		} catch {
			return buffer;
		}
	}
	return buffer;
}

/**
 * @param {string} target Origin of the real server, e.g. http://127.0.0.1:43210.
 */
export function createObservingProxy(target) {
	const origin = new URL(target);
	/** @type {any[]} */
	let records = [];

	const server = createServer((incoming, outgoing) => {
		const chunks = [];
		incoming.on('data', (chunk) => chunks.push(chunk));
		incoming.on('error', () => outgoing.destroy());
		incoming.on('end', () => {
			const bodyBuffer = Buffer.concat(chunks);
			const url = new URL(incoming.url ?? '/', origin);
			const record = {
				method: (incoming.method ?? 'GET').toUpperCase(),
				path: url.pathname,
				query: queryObject(url),
				headers: Object.fromEntries(
					Object.entries(incoming.headers).map(([key, value]) => [key.toLowerCase(), value])
				),
				body: decodeBody(bodyBuffer, incoming.headers),
				status: null,
				responseType: null,
				responseBody: undefined
			};
			records.push(record);

			const headers = { ...incoming.headers };
			headers.host = origin.host;
			delete headers['content-length'];
			headers['content-length'] = String(bodyBuffer.length);

			const forwarded = httpRequest(
				{
					protocol: origin.protocol,
					hostname: origin.hostname,
					port: origin.port,
					method: incoming.method,
					path: `${url.pathname}${url.search}`,
					headers
				},
				(response) => {
					record.status = response.statusCode ?? null;
					record.responseType = response.headers['content-type'] ?? null;
					const responseChunks = [];
					response.on('data', (chunk) => responseChunks.push(chunk));
					response.on('end', () => {
						const responseBuffer = Buffer.concat(responseChunks);
						if ((record.responseType ?? '').includes('json')) {
							try {
								record.responseBody = JSON.parse(responseBuffer.toString('utf8'));
							} catch {
								record.responseBody = responseBuffer;
							}
						}
					});
					outgoing.writeHead(response.statusCode ?? 502, response.headers);
					response.pipe(outgoing);
				}
			);

			forwarded.on('error', (error) => {
				record.status = 502;
				record.responseBody = String(error?.message ?? error);
				if (!outgoing.headersSent) outgoing.writeHead(502, { 'content-type': 'text/plain' });
				outgoing.end(`proxy error: ${record.responseBody}\n`);
			});
			forwarded.end(bodyBuffer);
		});
	});

	// WebSocket (`/socket`) upgrade: raw TCP passthrough, no frame inspection.
	server.on('upgrade', (incoming, socket, head) => {
		const targetSocket = connect(Number(origin.port), origin.hostname, () => {
			const headers = { ...incoming.headers, host: origin.host };
			const raw = Object.entries(headers)
				.map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
				.join('\r\n');
			targetSocket.write(`${incoming.method} ${incoming.url} HTTP/1.1\r\n${raw}\r\n\r\n`);
			if (head?.length) targetSocket.write(head);
			socket.pipe(targetSocket);
			targetSocket.pipe(socket);
		});
		targetSocket.on('error', () => socket.destroy());
		socket.on('error', () => targetSocket.destroy());
	});

	return {
		/** @returns {Promise<string>} Local proxy origin. */
		async listen() {
			await new Promise((resolve, reject) => {
				server.once('error', reject);
				server.listen(0, '127.0.0.1', resolve);
			});
			const address = server.address();
			if (!address || typeof address === 'string') throw new Error('proxy sans port TCP');
			return `http://127.0.0.1:${address.port}`;
		},
		/** @returns {any[]} */
		take() {
			const taken = records;
			records = [];
			return taken;
		},
		reset() {
			records = [];
		},
		async close() {
			await new Promise((resolve) => server.close(resolve));
		}
	};
}
