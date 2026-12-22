import { expect, test } from '@playwright/test';
import { waitForHydration } from './helpers';

test('liquidation map preview is labelled as simulated and stays out of search engines', async ({ page }) => {
	await page.goto('/liquidation-map');
	await expect(page.getByRole('heading', { level: 1, name: 'Hyperliquid liquidation map' })).toBeVisible();
	await expect(page.getByText('Preview with simulated data')).toBeVisible();
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
	await expect(page.locator('.liquidation-map-chart canvas')).toBeVisible();

	await waitForHydration(page);
	await page.getByText('ETH', { exact: true }).click();
	await expect(page).toHaveURL(/coin=ETH/);
	await expect(page.getByText('ETH price')).toBeVisible();

	await page.getByText('Profitable traders', { exact: true }).click();
	await expect(page).toHaveURL(/coin=ETH&traders=profitable/);
	await expect(page.getByText(/Trader profit is known for 95%/)).toBeVisible();
});
