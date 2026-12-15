import type { RequestEvent } from '@sveltejs/kit';
import { getCachedTopVaults } from '$lib/top-vaults/cache';
import type { TopVaults } from '$lib/top-vaults/schemas';
import { createTestVault } from '$lib/top-vaults/test-utils';
import { expect, test, vi } from 'vitest';
import { buildHistoricalTvlByAssetTypePayload } from './historical-tvl';
import { isHistoricalTvlAmmPool } from './historical-tvl-amm';
import { buildCurrentAssetTypeTvlSnapshot, type HistoricalTvlByAssetTypePayload } from './historical-tvl-asset-type';
import { createHistoricalTvlChartEndpoint } from './historical-tvl-chart-endpoint.server';

vi.mock('$lib/top-vaults/cache', () => ({ getCachedTopVaults: vi.fn() }));

test.each([
	['GM BTC [WBTC-USDC]', ['amm_pool_like', 'gmx_gm'], true],
	['GM swap [wstETH-WETH]', ['amm_pool_like', 'gmx_gm'], true],
	['GLV [WETH-USDC] · 061e', ['amm_pool_like', 'gmx_glv'], true],
	['GM swap [USDC-USD₮0]', ['amm_pool_like', 'gmx_gm'], false],
	['GM swap [USDC-USDC.e]', ['amm_pool_like', 'gmx_gm'], false],
	['GM ETH [WETH-WETH]', ['amm_pool_like', 'gmx_gm'], false],
	['GLV [USDG-USDG]', ['amm_pool_like', 'gmx_glv'], false],
	['GM [WETH-[USDC]', ['amm_pool_like', 'gmx_gm'], false],
	['GM USDC pool', ['amm_pool_like', 'gmx_gm'], false],
	['yb-LP WBTC', ['amm_pool_like', 'yield_basis_lt'], true],
	['GM ETH [WETH-USDC]', ['gmx_gm'], false],
	['USDC lending vault', [], false]
])('classifies %s from its pool exposure', (name, features, expected) => {
	expect(isHistoricalTvlAmmPool({ name, features, strategy_tags: null })).toBe(expected);
});

test('excludes the same pools from weekly TVL, daily TVL and the current snapshot', async () => {
	const options = { denomination: 'USDC', current_nav: 100_000, peak_nav: 200_000 };
	const vaults = [
		createTestVault('GM BTC [WBTC-USDC]', { ...options, features: ['amm_pool_like', 'gmx_gm'] }),
		createTestVault('GM swap [USDC-USD₮0]', { ...options, features: ['amm_pool_like', 'gmx_gm'] }),
		createTestVault('GM ETH [WETH-WETH]', { ...options, features: ['amm_pool_like', 'gmx_gm'] }),
		createTestVault('Stablecoin fund', { ...options, flags: ['tokenised_fund'] })
	];
	vi.mocked(getCachedTopVaults).mockResolvedValue({ vaults, generated_at: '2026-01-06T00:00:00Z' } as TopVaults);
	const get = createHistoricalTvlChartEndpoint(
		'historical-tvl-amm-test',
		buildHistoricalTvlByAssetTypePayload,
		(data, asOf) => ({
			current: buildCurrentAssetTypeTvlSnapshot(data, asOf)
		})
	);
	async function load(search: string): Promise<HistoricalTvlByAssetTypePayload> {
		const url = new URL(`http://localhost/chart-data${search}`);
		const response = await get({ fetch, url, request: new Request(url) } as RequestEvent);
		return response.json();
	}

	const [weekly, filteredWeekly, full, filteredFull] = await Promise.all([
		load('?resolution=weekly'),
		load('?resolution=weekly&include-amm=0'),
		load(''),
		load('?include-amm=0')
	]);
	expect(weekly).not.toHaveProperty('daily');
	expect(filteredWeekly).not.toHaveProperty('daily');
	expect(full.series).toEqual(weekly.series);
	expect(filteredFull.series).toEqual(filteredWeekly.series);
	expect(weekly.series.map((series) => series.values.at(-1))).toEqual([100_000, 300_000]);
	expect(filteredWeekly.series.map((series) => series.values.at(-1))).toEqual([100_000, 200_000]);
	expect(full.daily?.series.map((series) => series.values.at(-1))).toEqual([200_000, 600_000]);
	expect(filteredFull.daily?.series.map((series) => series.values.at(-1))).toEqual([200_000, 400_000]);
	expect(full.current.totalTvl).toBe(400_000);
	expect(filteredFull.current.totalTvl).toBe(300_000);
	expect(filteredFull.current).toEqual(filteredWeekly.current);
});
