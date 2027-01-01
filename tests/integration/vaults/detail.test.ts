import { expect, test } from '@playwright/test';
import { waitForHydration } from '../helpers';

test.describe('vault detail page', () => {
	for (const price of [[], [[1767225600, null]]]) {
		test(`explains missing stablecoin chart data for ${price.length ? 'null prices' : 'empty history'}`, async ({
			page
		}) => {
			await page.route('**/vaults/*/metrics.bin', (route) =>
				route.fulfill({ json: { price, tvl: [], utilisation: [] } })
			);
			await page.goto('/vaults/morpho-flagged-blacklisted-vault');

			const chart = page.locator('.vault-price-chart');
			await expect(chart.getByRole('heading', { name: 'Share token price' })).toBeVisible();
			await expect(chart.getByRole('alert')).toHaveText('Stablecoin exchange rate missing for USDC stablecoin');
			await expect(chart.getByTestId('tv-chart')).toHaveCount(0);
		});
	}

	test('renders available share token prices without a missing-rate error', async ({ page }) => {
		await page.route('**/vaults/*/metrics.bin', (route) =>
			route.fulfill({
				json: {
					price: [
						[1767225600, 1],
						[1767312000, 1.01]
					],
					tvl: [],
					utilisation: []
				}
			})
		);
		await page.goto('/vaults/morpho-flagged-blacklisted-vault');
		await waitForHydration(page);

		const chart = page.locator('.vault-price-chart');
		await expect(chart.getByTestId('tv-chart').locator('canvas').first()).toBeVisible();
		await expect(chart.getByRole('alert')).toHaveCount(0);
	});

	test('distinguishes a failed chart request from missing stablecoin rates', async ({ page }) => {
		await page.route('**/vaults/*/metrics.bin', (route) =>
			route.fulfill({ status: 500, json: { message: 'Unavailable' } })
		);
		await page.goto('/vaults/morpho-flagged-blacklisted-vault');

		await expect(page.locator('.vault-price-chart').getByRole('alert')).toHaveText(
			'Unable to load share token price data'
		);
	});

	test('preserves the chart period when copying or reloading the URL', async ({ page }) => {
		await page.goto('/vaults/morpho-flagged-blacklisted-vault?ref=shared#performance');
		await waitForHydration(page);

		const chart = page.locator('.vault-price-chart');
		await expect(chart.locator('input[value="3M"]')).toBeChecked();

		for (const [period, urlPeriod, metricLabel] of [
			['1M', '1M', '1M ann.'],
			['Max', 'max', 'Lifetime ann.'],
			['3M', '3M', '3M ann.']
		]) {
			await chart.getByText(period, { exact: true }).click();
			await expect.poll(() => new URL(page.url()).searchParams.get('period')).toBe(urlPeriod);
			expect(new URL(page.url()).searchParams.get('ref')).toBe('shared');
			expect(new URL(page.url()).hash).toBe('#performance');
			await expect(page.locator('.featured-metrics')).toContainText(metricLabel);

			const sharedUrl = page.url();
			await page.goto('about:blank');
			await page.goto(sharedUrl);
			await waitForHydration(page);
			await expect(chart.locator(`input[value="${period}"]`)).toBeChecked();
			await expect(page.locator('.featured-metrics')).toContainText(metricLabel);

			await page.reload();
			await waitForHydration(page);
			await expect(chart.locator(`input[value="${period}"]`)).toBeChecked();
			await expect(page.locator('.featured-metrics')).toContainText(metricLabel);
		}
	});

	test('uses the default chart period for an unsupported URL value', async ({ page }) => {
		await page.goto('/vaults/morpho-flagged-blacklisted-vault?period=invalid');
		await waitForHydration(page);

		await expect(page.locator('.vault-price-chart input[value="3M"]')).toBeChecked();
		await expect(page.locator('.featured-metrics')).toContainText('3M ann.');
	});

	test('does not duplicate generated Morpho risk notes', async ({ page }) => {
		await page.goto('/vaults/morpho-flagged-blacklisted-vault');

		const alerts = page.locator('.alert-list');
		await expect(alerts).toHaveCount(1);
		await expect(alerts.first()).toHaveClass(/error/);
		await expect(alerts.first()).toContainText('Morpho red flags for this vault');
		await expect(alerts.first()).toContainText('Bad debt unrealized');
		await expect(page.locator('.notes')).toHaveCount(0);
	});

	test('renders Markdown in the blacklisted notice', async ({ page }) => {
		await page.goto('/vaults/abnormal-tvl-blacklisted-vault');

		const notice = page.locator('.notification-stack .alert-list.error');
		await expect(notice).toContainText('Blacklisted');
		await expect(notice.locator('strong', { hasText: 'abnormal' })).toBeVisible();
		await expect(notice.getByRole('link', { name: 'TVL review' })).toHaveAttribute(
			'href',
			'https://example.com/tvl-review'
		);
		await expect(notice.locator('p')).toHaveCount(2);
		await expect(notice).toContainText('Do not rely on the reported TVL.');
		await expect(notice).not.toContainText('**');
	});

	test('hides header actions on mobile', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/vaults/morpho-flagged-blacklisted-vault');

		await expect(page.locator('.cta-actions')).toBeHidden();
	});

	test('shows each Lagoon status once when display flags overlap with vault flags', async ({ page }) => {
		await page.goto('/vaults/lagoon-paused-vault');

		const notices = page.locator('.notification-stack');
		await expect(notices.locator('.alert-list.error')).toContainText('Vault paused');
		await expect(notices.locator('.alert-list.error')).toContainText(
			'Deposits, withdrawals and share transfers are paused.'
		);
		await expect(notices.locator('.alert-list.warning')).toContainText('Unlisted vault');
		await expect(notices.locator('.alert-list')).toHaveCount(2);
		await expect(page.locator('.transaction-status .status-value')).toHaveText(['Paused', 'Paused']);
		await expect(page.locator('.notes')).toContainText('Manual note from the vault dataset.');
	});

	test('shows the Lagoon deposit closure over an older cap while keeping the withdrawal warning', async ({ page }) => {
		await page.goto('/vaults/lagoon-closed-vault');

		const warnings = page.locator('.notification-stack .alert-list.warning');
		await expect(warnings).toHaveCount(2);
		await expect(warnings.getByText('Deposits closed', { exact: true })).toBeVisible();
		await expect(warnings.getByText('Withdrawals may be disabled for this vault')).toBeVisible();
		await expect(page.locator('.transaction-status .status-value')).toHaveText([
			'Closed',
			'Withdrawals are temporarily restricted'
		]);
	});

	// The tokenised-fund info alert on `/vaults/deposit-disabled-vault` is asserted in `funds.test.ts`.
	test('explains deposit and withdrawal availability for each vault status', async ({ page }) => {
		const warning = '.notification-stack .alert-list.warning';
		const cases = [
			{ path: '/vaults/withdrawal-disabled-vault', alert: warning, text: 'Withdrawals may be disabled for this vault' },
			{
				path: '/vaults/deposit-and-withdrawal-disabled-vault',
				alert: warning,
				text: 'Deposits and withdrawals may be disabled for this vault'
			},
			{
				path: '/vaults/capped-and-withdrawal-disabled-vault',
				alert: warning,
				text: 'Deposits are capped and withdrawals may be disabled for this vault'
			},
			{
				// a tokenised fund gets the fund disclaimer instead of the permissioned-vault warning
				path: '/vaults/private-tokenised-fund',
				alert: '.notification-stack .alert-list.info',
				text: 'Private tokenised fund is a tokenised fund',
				absent: warning
			},
			{
				path: '/vaults/deposit-cap-reached-vault',
				alert: '.transaction-status',
				text: 'Deposits Capped',
				absentText: 'Deposits Open'
			}
		];

		for (const { path, alert, text, absent, absentText } of cases) {
			await test.step(path, async () => {
				await page.goto(path);
				const element = page.locator(alert).first();
				await expect(element).toBeVisible();
				await expect(element).toContainText(text);
				if (absent) await expect(page.locator(absent)).toHaveCount(0);
				if (absentText) await expect(element).not.toContainText(absentText);
			});
		}
	});
});
