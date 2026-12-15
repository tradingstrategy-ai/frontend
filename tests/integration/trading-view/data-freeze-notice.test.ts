import { expect, test } from '@playwright/test';

const notice = '[data-testid="dex-data-freeze-notice"]';

test.describe('DEX data freeze notice', () => {
	for (const path of [
		'/trading-view/blockchains',
		'/trading-view/trading-pairs',
		'/trading-view/ethereum/uniswap-v3',
		'/trading-view/ethereum/uniswap-v2/eth-usdc',
		'/trading-view/backtesting'
	]) {
		test(`is shown on ${path}`, async ({ page }) => {
			await page.goto(path);

			const alert = page.locator(notice);
			await expect(alert).toBeVisible();
			await expect(alert).toContainText('DEX data is only updated until 10 December 2026');
			await expect(alert.locator('time')).toHaveAttribute('datetime', '2026-12-10');
			await expect(alert.getByRole('link', { name: 'Explore vaults' })).toHaveAttribute('href', '/vaults');
		});
	}

	test('backtesting page states the freeze date instead of offering API key sign-up', async ({ page }) => {
		await page.goto('/trading-view/backtesting');

		const intro = page.locator('.backtesting-page header');
		await expect(intro).toContainText('only updated until 10 December 2026');
		await expect(page.getByRole('link', { name: /sign up/i })).toHaveCount(0);
	});

	test('is not shown on vault pages', async ({ page }) => {
		await page.goto('/vaults');
		await expect(page.locator(notice)).toHaveCount(0);
	});
});
