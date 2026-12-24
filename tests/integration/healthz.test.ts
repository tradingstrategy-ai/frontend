import { expect, test } from '@playwright/test';

test.describe('health endpoint', () => {
	test('reports every check and is never cached', async ({ request }) => {
		const response = await request.get('/healthz');

		expect(response.status()).toBe(200);
		expect(response.headers()['cache-control']).toBe('no-store');

		const body = await response.json();
		expect(body.ok).toBe(true);
		expect(body.stuckSlots).toBe(0);
		expect(body.threadpool.dns.ok).toBe(true);
		expect(body.threadpool.fs.ok).toBe(true);
	});
});
