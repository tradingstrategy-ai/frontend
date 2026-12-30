import { expect, test } from '@playwright/test';

/**
 * The fixture is reduced from the live strategy on 2026-12-30. It keeps the three values that used to
 * make the whole state fail validation: CCTP bridge positions (17, 64), a Lighter pool without an EVM
 * address (59), and a recovered transaction hash without its 0x prefix (position 55, trade 112).
 */
const base = '/strategies/defi-ecosystem-vault';

test('lists bridge, Lighter pool and vault positions', async ({ page }) => {
	await page.goto(`${base}/open-positions`);
	const menu = page.locator('nav.strategy-nav .menu-wrapper');
	await expect(menu.getByRole('link', { name: 'Open positions 3' })).toBeVisible();
	await expect(menu.getByRole('link', { name: 'Closed positions 1' })).toBeVisible();

	const row = (name: string) => page.getByRole('row').filter({ hasText: name });
	await expect(row('USDC on Ethereum')).toContainText('CCTP bridge');
	await expect(row('Steady Wealth Builder')).toBeVisible();
	await expect(row('Upshift Wildcat USD')).toBeVisible();

	await page.goto(`${base}/closed-positions`);
	await expect(row('USDC on Monad')).toContainText('CCTP bridge');
});

test('links each transaction of a bridge trade to its own chain', async ({ page }) => {
	await page.goto(`${base}/open-positions/64/trade-126`);
	await expect(page.getByRole('heading', { name: /Bridge out USDC/ })).toBeVisible();

	const transactions = page.locator('.transaction-table').getByRole('row');
	await expect(transactions.filter({ hasText: 'Arbitrum One' }).first().getByRole('link')).toHaveAttribute(
		'href',
		/^https:\/\/arbiscan\.io\/tx\/0x/
	);
	await expect(transactions.filter({ hasText: 'Ethereum' }).getByRole('link')).toHaveAttribute(
		'href',
		/^https:\/\/etherscan\.io\/tx\/0x/
	);
});

test('links a recovered transaction saved without a 0x prefix', async ({ page }) => {
	await page.goto(`${base}/open-positions/55/trade-112`);
	await expect(page.locator('.transaction-table').getByRole('link', { name: '0xca9f7c23' })).toHaveAttribute(
		'href',
		/^https:\/\/etherscan\.io\/tx\/0xca9f7c23[0-9a-f]{56}$/
	);
});

// The chart request is not mocked: this only checks that the page accepts the state instead of returning 503
test('performance page accepts the state', async ({ page }) => {
	const response = await page.goto(`${base}/performance`);
	expect(response?.status()).toBe(200);
	await expect(page.getByRole('heading', { name: 'Performance', exact: true })).toBeVisible();
});
