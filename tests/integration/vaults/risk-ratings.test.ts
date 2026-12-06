import { expect, test } from '@playwright/test';

test('CORE3 ratings match the provider-wide non-blacklisted population', async ({ page }) => {
	await page.goto('/vaults/core3-ratings');

	const rows = page.locator('tbody tr.targetable');
	await expect(rows).toHaveCount(3);
	await expect(rows.filter({ hasText: 'Provider rated vault' })).toHaveCount(1);
	await expect(rows.filter({ hasText: 'Provider rated unknown protocol vault' })).toHaveCount(1);
	await expect(rows.filter({ hasText: 'Provider rated AMM vault' })).toHaveCount(1);
	await expect(rows.filter({ hasText: 'Abnormal TVL blacklisted vault' })).toHaveCount(0);
	await expect(page.getByTestId('top-vaults-meta')).toContainText('3 vaults');
	await expect(page.getByTestId('show-blacklisted-vaults')).toHaveCount(0);
});

test('CORE3 ratings list the safest rating first by default', async ({ page }) => {
	await page.goto('/vaults/core3-ratings');

	const rows = page.locator('tbody tr.targetable');
	await expect(rows.nth(0)).toContainText('Provider rated vault');
	await expect(rows.nth(1)).toContainText('Provider rated unknown protocol vault');
	await expect(rows.nth(2)).toContainText('Provider rated AMM vault');
});
