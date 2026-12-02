import { vaultChartLinks } from '../../../src/lib/top-vaults/vault-chart-links';
import { expect, test, type Page } from '@playwright/test';

async function expectNativeHistoricalWatermark(page: Page) {
	await expect
		.poll(async () =>
			page.evaluate(() => {
				const echartsApi = window.echarts;
				const container = document.querySelector('.chart-canvas');
				const graphic = container ? echartsApi?.getInstanceByDom(container)?.getOption?.().graphic : undefined;
				const elements = Array.isArray(graphic) ? (graphic[0]?.elements ?? []) : [];
				return elements.some((element) => element.id === 'chart-watermark');
			})
		)
		.toBe(true);
}

test.describe('historical vault TVL by chain chart data endpoint', () => {
	test('returns cached JSON payload with aligned series data', async ({ request }) => {
		const response = await request.get('/vaults/historical-tvl-chain/chart-data');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('application/json');
		expect(response.headers()['cache-control']).toBe('public, max-age=86400');

		const data = await response.json();
		expect(data.generatedAt).toEqual(expect.any(String));
		expect(data.durationMs).toEqual(expect.any(Number));
		expect(data.cacheTtlSeconds).toBe(86400);
		expect(data.weeks).toBeInstanceOf(Array);
		expect(data.weeks.length).toBeGreaterThan(0);
		expect(data.weeks).toEqual([...data.weeks].sort());
		expect(data.series).toBeInstanceOf(Array);
		expect(data.series.length).toBeGreaterThan(0);
		expect(data.meta.excludedBlacklistedVaults).toBeGreaterThanOrEqual(1);

		for (const series of data.series) {
			expect(series.key).toEqual(expect.any(String));
			expect(series.label).toEqual(expect.any(String));
			expect(series.chainIds).toBeInstanceOf(Array);
			expect(series.values).toHaveLength(data.weeks.length);
		}
	});

	test('serves a Brotli-compressed weekly-only response when requested', async ({ request }) => {
		const response = await request.get('/vaults/historical-tvl-chain/chart-data.bin?resolution=weekly', {
			headers: { 'accept-encoding': 'br' }
		});

		expect(response.status()).toBe(200);
		expect(response.headers()['content-encoding']).toBe('br');
		expect(response.headers()['vary']).toBe('Accept-Encoding');

		const data = await response.json();
		expect(data.series.length).toBeGreaterThan(0);
		expect(data).not.toHaveProperty('daily');
	});
});

test.describe('historical vault TVL by chain page', () => {
	test('recovers from a transient chart-data 500 without a page reload', async ({ page }) => {
		const resolutions: Array<string | null> = [];
		await page.route('**/vaults/historical-tvl-chain/chart-data.bin?*', async (route) => {
			resolutions.push(new URL(route.request().url()).searchParams.get('resolution'));
			if (resolutions.length === 1) {
				await route.fulfill({ status: 500, body: 'Internal error' });
			} else {
				await route.continue();
			}
		});
		await page.goto('/vaults/historical-tvl-chain');
		await expect(page.locator('.chart-canvas canvas')).toBeVisible({ timeout: 15000 });
		expect(resolutions).toEqual(['weekly', 'weekly']);
		await expect(page.getByTestId('vault-scatter-plot')).not.toContainText('Failed to fetch');
	});

	test('renders the ECharts chart canvas without JavaScript errors', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (err) => errors.push(err.message));

		await page.goto('/vaults/historical-tvl-chain');

		const plotWrapper = page.getByTestId('vault-scatter-plot');
		await expect(plotWrapper).toBeVisible();

		const chart = plotWrapper.locator('.chart-canvas canvas');
		await expect(chart).toBeVisible({ timeout: 15000 });
		await expectNativeHistoricalWatermark(page);

		// in-page "See charts" link row (ScatterPlotSelector), distinct from the Charts nav dropdown
		const selector = page.locator('.scatter-plot-selector');
		await expect(selector).toBeVisible();
		await expect(selector.locator('a')).toHaveCount(vaultChartLinks.length);

		expect(errors).toHaveLength(0);
	});
});
