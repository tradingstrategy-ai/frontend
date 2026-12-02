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

test.describe('historical vault TVL by vault protocol chart data endpoint', () => {
	test('returns cached JSON payload with aligned series data', async ({ request }) => {
		const response = await request.get('/vaults/historical-tvl-protocol/chart-data');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toContain('application/json');
		expect(response.headers()['cache-control']).toBe('public, max-age=86400');

		const data = await response.json();
		expect(data.generatedAt).toEqual(expect.any(String));
		expect(data.durationMs).toEqual(expect.any(Number));
		expect(data.cacheTtlSeconds).toBe(86400);
		expect(data.weeks.length).toBeGreaterThan(0);
		expect(data.series.length).toBeGreaterThan(0);
		expect(data.meta.excludedBlacklistedVaults).toBeGreaterThanOrEqual(1);

		for (const series of data.series) {
			expect(series.key).toEqual(expect.any(String));
			expect(series.label).toEqual(expect.any(String));
			expect(series.protocolSlug).toEqual(expect.any(String));
			expect(series.values).toHaveLength(data.weeks.length);
		}

		const weeklyResponse = await request.get('/vaults/historical-tvl-protocol/chart-data.bin?resolution=weekly');
		expect(weeklyResponse.ok()).toBe(true);
		const weekly = await weeklyResponse.json();
		expect(weekly.weeks).toEqual(data.weeks);
		expect(weekly.series).toEqual(data.series);
		expect(weekly).not.toHaveProperty('daily');
		expect(data.daily.weeks.length).toBeGreaterThan(data.weeks.length);
	});
});

test.describe('historical vault TVL by vault protocol page', () => {
	test('renders the ECharts chart canvas', async ({ page }) => {
		await page.goto('/vaults/historical-tvl-protocol');
		const plotWrapper = page.getByTestId('vault-scatter-plot');
		await expect(plotWrapper).toBeVisible();
		await expect(plotWrapper.locator('.chart-canvas canvas')).toBeVisible({ timeout: 15000 });
		await expectNativeHistoricalWatermark(page);
	});

	test('loads daily history only when requested and reuses it across short ranges', async ({ page }) => {
		const resolutions: Array<string | null> = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (url.pathname === '/vaults/historical-tvl-protocol/chart-data.bin') {
				resolutions.push(url.searchParams.get('resolution'));
			}
		});

		await page.goto('/vaults/historical-tvl-protocol');
		const chart = page.locator('.chart-canvas canvas');
		const summary = page.locator('.chart-summary');
		await expect(chart).toBeVisible();
		await expect(summary).toContainText('weekly average');
		expect(resolutions).toEqual(['weekly']);

		await page.getByText('1y', { exact: true }).click();
		await expect(summary).toContainText('As of');
		await expect(chart).toBeVisible();
		await page.getByText('3m', { exact: true }).click();
		await expect(page).toHaveURL(/history=3m/);
		await expect(chart).toBeVisible();
		await page.getByText('All-time', { exact: true }).click();
		await expect(summary).toContainText('weekly average');
		expect(resolutions).toEqual(['weekly', null]);
	});

	test('loads daily history directly from a shared short-range URL', async ({ page }) => {
		const dataRequest = page.waitForRequest('**/vaults/historical-tvl-protocol/chart-data.bin?*');
		await page.goto('/vaults/historical-tvl-protocol?history=3m');
		expect(new URL((await dataRequest).url()).searchParams.has('resolution')).toBe(false);
		await expect(page.locator('.chart-canvas canvas')).toBeVisible();
		await expect(page.locator('.chart-summary')).toContainText('As of');
	});

	test('can return to All-time and retry after a daily load fails', async ({ page }) => {
		await page.route(
			(url) => url.pathname.endsWith('/historical-tvl-protocol/chart-data.bin') && !url.searchParams.has('resolution'),
			(route) => route.fulfill({ status: 400 }),
			{ times: 1 }
		);
		await page.goto('/vaults/historical-tvl-protocol');
		const plot = page.getByTestId('vault-scatter-plot');
		const chart = plot.locator('.chart-canvas canvas');
		await expect(chart).toBeVisible();
		await plot.getByText('1y', { exact: true }).click();
		await expect(plot).toContainText('Failed to fetch historical chart data: 400');
		await plot.getByText('All-time', { exact: true }).click();
		await expect(chart).toBeVisible();
		await plot.getByText('1y', { exact: true }).click();
		await expect(plot.locator('.chart-summary')).toContainText('As of');
		await expect(chart).toBeVisible();
	});
});
