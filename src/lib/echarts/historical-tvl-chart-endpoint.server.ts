import type { RequestHandler } from '@sveltejs/kit';
import { compressedJsonResponse, compressJson } from '$lib/server/compressed-json';
import { createWarmCache } from '$lib/server/warm-cache';
import { getCachedTopVaults } from '$lib/top-vaults/cache';
import type { TopVaults } from '$lib/top-vaults/schemas';
import {
	HISTORICAL_TVL_CACHE_TTL_SECONDS,
	type HistoricalTvlPayload,
	type HistoricalWeeklyVaultRow
} from './historical-tvl';
import { createHistoricalTvlEndpoint } from './historical-tvl-endpoint';
import { isHistoricalTvlAmmPool } from './historical-tvl-amm';
import { getIncludeAmm } from './historical-tvl-options';
import {
	getHistoricalDailyVaultRows,
	getHistoricalWeeklyVaultRows,
	getMockDailyVaultRows,
	getMockWeeklyVaultRows
} from './historical-tvl-server';

/**
 * Serve a weekly-only chart on demand while retaining the combined response for shorter ranges.
 * Both responses share the weekly parquet scan and aggregation.
 *
 * @param name Cache name prefix for this chart.
 * @param build Aggregate a set of weekly or daily vault observations.
 * @param buildSnapshot Optional current TVL fields to include in both responses.
 */
export function createHistoricalTvlChartEndpoint(
	name: string,
	build: (rows: HistoricalWeeklyVaultRow[], vaults: TopVaults['vaults'], durationMs: number) => HistoricalTvlPayload,
	buildSnapshot?: (vaults: TopVaults['vaults'], asOf: TopVaults['generated_at']) => object
): RequestHandler {
	const weeklyChart = createWarmCache({
		name: `${name}-weekly-chart`,
		refreshIntervalMs: HISTORICAL_TVL_CACHE_TTL_SECONDS * 1000,
		load: async (key, fetch) => {
			const startedAt = performance.now();
			const topVaults = await getCachedTopVaults(fetch);
			const vaults =
				key === '0' ? topVaults.vaults.filter((vault) => !isHistoricalTvlAmmPool(vault)) : topVaults.vaults;
			const rows =
				import.meta.env.MODE === 'test'
					? getMockWeeklyVaultRows(topVaults.vaults)
					: await getHistoricalWeeklyVaultRows();
			const payload = {
				...build(rows, vaults, performance.now() - startedAt),
				...buildSnapshot?.(vaults, topVaults.generated_at)
			};
			return { payload, compressed: await compressJson(payload) };
		}
	});

	const fullChart = createHistoricalTvlEndpoint(`${name}-chart`, async (fetch, includeAmm) => {
		const startedAt = performance.now();
		const { vaults } = await getCachedTopVaults(fetch);
		const [weekly, dailyRows] = await Promise.all([
			weeklyChart.get(fetch, includeAmm ? '1' : '0'),
			import.meta.env.MODE === 'test' ? getMockDailyVaultRows(vaults) : getHistoricalDailyVaultRows()
		]);
		const durationMs = Math.round(performance.now() - startedAt);
		const daily = build(dailyRows, includeAmm ? vaults : vaults.filter((vault) => !isHistoricalTvlAmmPool(vault)), 0);
		return {
			...weekly.payload,
			durationMs,
			generatedAt: daily.generatedAt,
			daily: { weeks: daily.weeks, series: daily.series }
		};
	});

	return async (event) => {
		if (event.url.searchParams.get('resolution') !== 'weekly') return fullChart(event);

		const { compressed } = await weeklyChart.get(event.fetch, getIncludeAmm(event.url.searchParams));
		return compressedJsonResponse(compressed, event.request, `public, max-age=${HISTORICAL_TVL_CACHE_TTL_SECONDS}`);
	};
}
