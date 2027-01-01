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
