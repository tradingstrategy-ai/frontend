import { expect, test } from '@playwright/test';
import type { HistoricalTvlPayload } from '../../../src/lib/echarts/historical-tvl';
import type { HistoricalTvlByAssetTypePayload } from '../../../src/lib/echarts/historical-tvl-asset-type';
import { vaultChartLinks } from '../../../src/lib/top-vaults/vault-chart-links';
import { waitForHydration } from '../helpers';

test('historical asset type payload splits the full TVL into two categories', async ({ request }) => {
	const response = await request.get('/vaults/historical-tvl-asset-type/chart-data');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('application/json');
	expect(response.headers()['cache-control']).toBe('public, max-age=86400');
	const payload = (await response.json()) as HistoricalTvlByAssetTypePayload;
	expect(payload.current.series.map((series) => series.key)).toEqual(['tokenised-funds', 'vaults']);
	expect(payload.current.totalTvl).toBe(payload.current.series.reduce((total, series) => total + series.tvl, 0));
	expect(Number.isNaN(Date.parse(payload.current.asOf))).toBe(false);
	const weeklyResponse = await request.get('/vaults/historical-tvl-asset-type/chart-data.bin?resolution=weekly');
	expect(weeklyResponse.ok()).toBe(true);
	const weeklyPayload = (await weeklyResponse.json()) as HistoricalTvlByAssetTypePayload;
	expect(weeklyPayload.current).toEqual(payload.current);
	expect(weeklyPayload).not.toHaveProperty('daily');
	const chainResponse = await request.get('/vaults/historical-tvl-chain/chart-data');
	expect(chainResponse.status()).toBe(200);
	const chainPayload = (await chainResponse.json()) as HistoricalTvlPayload;

	for (const source of [undefined, 'daily'] as const) {
		const data = source ? payload[source]! : payload;
		const chainData = source ? chainPayload[source]! : chainPayload;
		expect(data.weeks.length).toBeGreaterThan(0);
		expect(data.weeks).toEqual(chainData.weeks);
		expect(data.series.map((series) => series.key)).toEqual(['tokenised-funds', 'vaults']);
		for (const series of data.series) {
			expect(series.values).toHaveLength(data.weeks.length);
			expect(series.values.at(-1)).toBeGreaterThan(0);
		}
		for (const [index] of data.weeks.entries()) {
			expect(data.series.reduce((sum, series) => sum + series.values[index], 0)).toBeCloseTo(
				chainData.series.reduce((sum, series) => sum + series.values[index], 0),
				2
			);
		}
	}
});

test('renders the fund and vault chart with navigation and share/history controls', async ({ page }) => {
	const requests: Array<string | null> = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname === '/vaults/historical-tvl-asset-type/chart-data.bin') {
			requests.push(url.searchParams.get('resolution'));
		}
	});
	await page.goto('/vaults/historical-tvl-asset-type');
	await expect(page.locator('h1')).toHaveText('Tokenised funds vs. vaults TVL');
	await waitForHydration(page);
	const chart = page.getByTestId('vault-scatter-plot');
	await expect(chart.locator('.chart-canvas canvas')).toBeVisible({ timeout: 15000 });
	await expect(chart.locator('.group-chip')).toHaveText(['Tokenised funds', 'Vaults']);
	await expect(page.getByTestId('asset-type-current-tvl')).toContainText('Latest reported TVL');
	await expect(chart.locator('.chart-summary')).toContainText('weekly average');
	expect(requests).toEqual(['weekly']);
	await expect(chart.locator('.chart-summary')).not.toContainText('Today');
	const selector = page.locator('.scatter-plot-selector');
	await expect(selector.locator('a')).toHaveCount(vaultChartLinks.length);
	await expect(selector.locator('a.active')).toHaveText('Tokenised funds vs. vaults TVL');

	await chart.locator('label', { hasText: 'Market share' }).click();
	await expect(page).toHaveURL(/chart=market-share/);
	await chart.locator('label', { hasText: '3m' }).click();
	await expect(page).toHaveURL(/history=3m/);
	await expect(chart.locator('.chart-summary')).toContainText('As of');
	expect(requests).toEqual(['weekly', null]);
	await chart.getByRole('button', { name: 'Vaults', exact: true }).click();
	const currentTotal = page.locator('[data-asset-type="total"] strong');
	const initialTotal = Number((await currentTotal.getAttribute('title'))?.replace(/[^0-9]/g, ''));
	expect(initialTotal).toBeGreaterThan(750_000);
	const includeAmm = chart.getByRole('checkbox', { name: 'Include AMM pools with non-stablecoin exposure' });
	await expect(includeAmm).toBeChecked();
	await includeAmm.uncheck();
	await expect(page).toHaveURL(/[?&]include-amm=0(?:&|$)/);
	await expect(chart.locator('.chart-summary')).toContainText('As of');
	const filteredTotal = new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		maximumFractionDigits: 0
	}).format(initialTotal - 750_000);
	await expect(currentTotal).toHaveAttribute('title', filteredTotal);
	expect(requests).toEqual(['weekly', null, null]);
	await page.reload();
	await expect(includeAmm).not.toBeChecked();
	await expect(chart.locator('input[value="market-share"]')).toBeChecked();
	await expect(chart.locator('input[value="3m"]')).toBeChecked();
	await expect(chart.locator('.chart-canvas canvas')).toBeVisible({ timeout: 15000 });
	await expect(chart.getByRole('button', { name: 'Vaults', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(chart.getByRole('button', { name: 'Tokenised funds', exact: true })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
	await expect(chart.locator('.chart-summary')).toContainText('As of');
	await expect(chart.locator('.chart-summary')).not.toContainText('weekly average');
	await expect(currentTotal).toHaveAttribute('title', filteredTotal);
});

test('cancels a superseded AMM request and reuses the loaded chart', async ({ page }) => {
	await page.goto('/vaults/historical-tvl-asset-type');
	await waitForHydration(page);
	const chart = page.getByTestId('vault-scatter-plot');
	const summary = chart.locator('.chart-summary');
	await expect(summary).toContainText('weekly average');
	const initialSummary = await summary.textContent();
	const requests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/historical-tvl-asset-type/chart-data.bin')) requests.push(request.url());
	});

	const pending = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	await page.route('**/historical-tvl-asset-type/chart-data.bin?*', async (route) => {
		pending.resolve();
		await release.promise;
		// The browser may already have cancelled the intercepted request.
		await route.continue().catch(() => undefined);
	});
	const includeAmm = chart.getByRole('checkbox', { name: 'Include AMM pools with non-stablecoin exposure' });
	try {
		await includeAmm.uncheck();
		await pending.promise;
		await expect(chart.getByText('Loading historical vault TVL', { exact: false })).toBeVisible();
		const cancelled = page.waitForEvent('requestfailed', (request) => request.url().includes('include-amm=0'));
		await includeAmm.check();
		await cancelled;
		await expect(summary).toHaveText(initialSummary!);
		expect(requests).toHaveLength(1);
	} finally {
		release.resolve();
	}
});
