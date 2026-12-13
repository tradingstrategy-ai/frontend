import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('$lib/config', () => ({ backendUrl: 'https://backend.test/api' }));

import { fetchPublicApi, PUBLIC_API_TIMEOUT_MS } from './public-api';

describe('fetchPublicApi when the backend is unavailable', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	test('returns the JSON payload on success', async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));

		await expect(fetchPublicApi(fetch, 'chains', { a: '1' })).resolves.toEqual({ ok: true });
		expect(fetch.mock.calls[0][0]).toBe('https://backend.test/api/chains?a=1');
	});

	test('maps a refused connection to a 503 instead of an unhandled 500', async () => {
		const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));

		await expect(fetchPublicApi(fetch, 'exchanges')).rejects.toMatchObject({
			status: 503,
			body: { message: 'Service Unavailable' }
		});
	});

	test('maps backend 5xx responses to 503 and keeps 4xx statuses', async () => {
		const down = vi.fn().mockResolvedValue(new Response('db gone', { status: 500, statusText: 'Server Error' }));
		await expect(fetchPublicApi(down, 'pairs')).rejects.toMatchObject({ status: 503 });

		const missing = vi.fn().mockResolvedValue(new Response('nope', { status: 404, statusText: 'Not Found' }));
		await expect(fetchPublicApi(missing, 'pair-details')).rejects.toMatchObject({ status: 404 });
	});

	test('maps a non-JSON body (e.g. a proxy error page) to 503', async () => {
		const fetch = vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 200 }));

		await expect(fetchPublicApi(fetch, 'tokens')).rejects.toMatchObject({ status: 503 });
	});

	test('gives up on a backend that accepts the request but never answers', async () => {
		vi.useFakeTimers();
		// Resolve only when the request is aborted, like a real hanging connection.
		const fetch = vi.fn(
			(_url: string, init?: RequestInit) =>
				new Promise<Response>((_, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
				})
		);

		const pending = fetchPublicApi(fetch as never, 'impressive-numbers');
		const assertion = expect(pending).rejects.toMatchObject({ status: 503 });
		await vi.advanceTimersByTimeAsync(PUBLIC_API_TIMEOUT_MS + 1);
		await assertion;
	});

	test('still resolves to undefined when superseded by a newer request', async () => {
		const fetch = vi.fn(
			(_url: string, init?: RequestInit) =>
				new Promise<Response>((resolve, reject) => {
					init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
					if (fetch.mock.calls.length === 2) resolve(Response.json({ latest: true }));
				})
		);

		const first = fetchPublicApi(fetch as never, 'pairs', {}, { abortPrevious: true });
		const second = fetchPublicApi(fetch as never, 'pairs', {}, { abortPrevious: true });

		await expect(first).resolves.toBeUndefined();
		await expect(second).resolves.toEqual({ latest: true });
	});
});
