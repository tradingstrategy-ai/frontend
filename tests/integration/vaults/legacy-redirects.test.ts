import { expect, test } from '@playwright/test';

test.describe('legacy chain vault URLs', () => {
	test('redirect straight to the current vault page when the address is known', async ({ request }) => {
		const response = await request.get(
			'/trading-view/arbitrum/vaults/old-slug?a=0x2000000000000000000000000000000000000001',
			{ maxRedirects: 0 }
		);

		expect(response.status()).toBe(301);
		// SvelteKit `resolve()` makes the Location relative to the request path
		const target = new URL(response.headers().location, 'http://localhost/trading-view/arbitrum/vaults/old-slug');
		expect(target.pathname).toBe('/vaults/gm-eth-weth-usdc');
	});

	test('redirect an unknown address to the address route', async ({ request }) => {
		const response = await request.get(
			'/trading-view/hyperliquid/vaults/rektober-2?a=0xE3C97B18216F58AF4B9C1347D0EE010C42E6A85D&ref=trading-strategy.ghost.io',
			{ maxRedirects: 0 }
		);

		expect(response.status()).toBe(301);
		expect(response.headers().location).toBe('/vaults/address/0xe3c97b18216f58af4b9c1347d0ee010c42e6a85d');
	});

	test('redirect by slug without an address', async ({ request }) => {
		const response = await request.get('/trading-view/ethereum/vaults/some-vault?a=not-an-address', {
			maxRedirects: 0
		});

		expect(response.status()).toBe(301);
		expect(response.headers().location).toBe('/vaults/some-vault');
	});
});

test.describe('retired API key sign-up URLs', () => {
	for (const path of ['/vaults/api/register', '/trading-view/api', '/trading-view/api?utm_source=docs']) {
		test(`${path} redirects to the API overview`, async ({ request }) => {
			const response = await request.get(path, { maxRedirects: 0 });

			expect(response.status()).toBe(301);
			expect(response.headers().location).toBe('/vaults/api');
		});
	}
});

test.describe('retired DEX market data URLs', () => {
	test('the blockchain index redirects to the vault chain index', async ({ request }) => {
		const response = await request.get('/trading-view/blockchains', { maxRedirects: 0 });

		expect(response.status()).toBe(301);
		expect(response.headers().location).toBe('/vaults/chains');
	});

	test('a chain overview redirects to the vaults on that chain', async ({ request }) => {
		const response = await request.get('/trading-view/ethereum', { maxRedirects: 0 });

		expect(response.status()).toBe(301);
		expect(response.headers().location).toBe('/vaults/chains/ethereum');
	});

	for (const path of [
		'/trading-view/exchanges',
		'/trading-view/trading-pairs',
		'/trading-view/lending-reserves',
		'/trading-view/backtesting',
		'/trading-view/top-list/daily-up',
		'/trading-view/ethereum/uniswap-v3',
		'/trading-view/ethereum/uniswap-v3/eth-usdc-fee-5',
		'/trading-view/ethereum/uniswap-v3/export-data',
		'/trading-view/ethereum/tokens/0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
		'/trading-view/ethereum/lending/aave-v3/usdc'
	]) {
		test(`${path} answers 410 Gone with the site chrome`, async ({ page }) => {
			const response = await page.goto(path);

			expect(response?.status()).toBe(410);
			await expect(page.getByRole('navigation').first()).toBeVisible();
		});
	}
});
