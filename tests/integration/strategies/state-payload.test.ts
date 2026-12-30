import { expect, test } from '@playwright/test';

/**
 * The executor's `/state` file is up to 60 MB uncompressed. The browser downloads it separately as
 * Brotli, so it must not also be embedded in the server-rendered HTML.
 */
const base = '/strategies/defi-ecosystem-vault';

const pages = {
	performance: 'Performance summary',
	'open-positions': 'USDC on Ethereum',
	'closed-positions': 'USDC on Monad',
	'open-positions/64': 'Position #64',
	'open-positions/64/trade-126': 'Bridge out USDC'
};

for (const [path, content] of Object.entries(pages)) {
	test(`${path} is server-rendered without embedding the state file`, async ({ request }) => {
		const response = await request.get(`${base}/${path}`, { headers: { Accept: 'text/html' } });
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(html).toContain(content);
		const embedded = [...html.matchAll(/data-sveltekit-fetched[^>]*data-url="([^"]*)"/g)].map(([, url]) => url);
		expect(embedded).toContainEqual(expect.stringMatching(/\/metadata$/));
		expect(embedded).not.toContainEqual(expect.stringMatching(/\/state$/));
	});
}

test('the browser downloads the state file once and hydrates the page', async ({ page }) => {
	const stateRequests: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname.endsWith('/state')) stateRequests.push(request.url());
	});
	await page.goto(`${base}/open-positions`);
	await page.getByRole('link', { name: 'Closed positions 1' }).click();
	await expect(page.getByRole('row').filter({ hasText: 'USDC on Monad' })).toBeVisible();
	expect(stateRequests).toHaveLength(1);
});
