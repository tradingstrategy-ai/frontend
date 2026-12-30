import { expect, type Page, test } from '@playwright/test';
import stateMock from '../../mocks/strategies/defi-ecosystem-vault-state.mock.json' with { type: 'json' };
import { waitForHydration } from '../helpers';

/**
 * The executor's `/state` file is up to 60 MB uncompressed. The browser downloads it separately as
 * Brotli, so it must not also be embedded in the server-rendered HTML.
 */
const base = '/strategies/defi-ecosystem-vault';

const isStateUrl = (url: URL) => url.pathname.endsWith('/state');
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

const pages = {
	performance: 'Performance summary',
	'open-positions': 'USDC on Ethereum',
	'closed-positions': 'USDC on Monad',
	'open-positions/64': 'Position #64',
	'open-positions/64/trade-126': 'Bridge out USDC',
	// does not wait for the state, so it used to embed it only when the download was fast enough
	info: 'Vault information'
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

test('the browser downloads the state file once', async ({ page }) => {
	let stateRequests = 0;
	let documents = 0;
	page.on('request', (request) => {
		if (isStateUrl(new URL(request.url()))) stateRequests++;
		if (request.resourceType() === 'document') documents++;
	});
	await page.goto(`${base}/open-positions`);
	await waitForHydration(page);
	await page.getByRole('link', { name: 'Closed positions 1' }).click();
	await expect(row(page, 'USDC on Monad')).toBeVisible();
	expect(stateRequests).toBe(1);
	expect(documents).toBe(1);
});

test('the server-rendered page is readable while the state file downloads', async ({ page }) => {
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route(isStateUrl, async (route) => {
		await held;
		await route.continue();
	});
	const requested = page.waitForRequest((request) => isStateUrl(new URL(request.url())));
	await page.goto(`${base}/open-positions`);
	await requested;
	await expect(row(page, 'USDC on Ethereum')).toBeVisible();
	await expect(page.locator('#navigation-panel-toggle')).not.toHaveAttribute('data-navigation-hydrated', 'true');
	release();
	await waitForHydration(page);
	await expect(row(page, 'USDC on Ethereum')).toBeVisible();
});

test('the page survives one failed state download', async ({ page }) => {
	const outcomes: string[] = [];
	page.on('requestfailed', (request) => isStateUrl(new URL(request.url())) && outcomes.push('failed'));
	page.on('response', (response) => isStateUrl(new URL(response.url())) && outcomes.push(String(response.status())));
	await page.route(isStateUrl, (route) => route.abort(), { times: 1 });
	await page.goto(`${base}/performance`);
	await waitForHydration(page);
	expect(outcomes).toEqual(['failed', '200']);
	await expect(page.getByRole('heading', { name: 'Performance', exact: true })).toBeVisible();
});

test('hydration navigates away from a position that closed after server rendering', async ({ page }) => {
	const { open_positions, closed_positions } = stateMock.body.portfolio;
	const { '64': closing, ...stillOpen } = open_positions;
	const portfolio = {
		...stateMock.body.portfolio,
		open_positions: stillOpen,
		closed_positions: { ...closed_positions, '64': { ...closing, closed_at: closing.opened_at + 86400 } }
	};
	await page.route(isStateUrl, (route) => route.fulfill({ json: { ...stateMock.body, portfolio } }));

	await page.goto(`${base}/open-positions`);
	await expect(page.getByRole('link', { name: 'Closed positions 2' })).toBeVisible();
	await expect(row(page, 'USDC on Ethereum')).toHaveCount(0);
	await expect(row(page, 'Steady Wealth Builder')).toBeVisible();

	// The mock server still has the position open and would redirect back, so answer for it here.
	// A live server reads the same executor as the browser and has the closed position by now.
	await page.route(`**${base}/closed-positions/64`, (route) => route.fulfill({ body: 'closed position' }));
	await page.goto(`${base}/open-positions/64`);
	await expect(page).toHaveURL(`${base}/closed-positions/64`);
});
