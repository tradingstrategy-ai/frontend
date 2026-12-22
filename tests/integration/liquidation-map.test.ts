import { expect, test } from '@playwright/test';
import { waitForHydration } from './helpers';

test('liquidation map preview is labelled as simulated and stays out of search engines', async ({ page }) => {
	await page.goto('/liquidation-map');
	await expect(page.getByRole('heading', { level: 1, name: 'Crypto liquidation map' })).toBeVisible();
	await expect(page.getByText('Preview with simulated data')).toBeVisible();
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
	await expect(page.locator('.dashboard-chart canvas')).toBeVisible();

	await waitForHydration(page);
	await page.getByText('Order books', { exact: true }).click();
	await expect(page.getByText('Resting orders')).toBeVisible();
	await page.getByRole('combobox', { name: 'Exchange', exact: true }).selectOption({ label: 'Binance' });
	await expect(page.getByRole('combobox', { name: 'Exchange', exact: true })).toHaveValue('binance');

	await page.getByText('ETH', { exact: true }).click();
	await expect(page).toHaveURL(/coin=ETH/);
	await expect(page.getByText('ETH price')).toBeVisible();

	await page.getByText('Profitable traders', { exact: true }).click();
	await expect(page).toHaveURL(/coin=ETH&traders=profitable/);
	await expect(page.getByText(/Trader profit is known for 95%/)).toBeVisible();
});

test('liquidation map chart data rejects unknown coins', async ({ request }) => {
	expect((await request.get('/liquidation-map/chart-data?coin=BTC')).status()).toBe(200);
	expect((await request.get('/liquidation-map/chart-data?coin=DOGE')).status()).toBe(400);
});
