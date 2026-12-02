import { buildHistoricalTvlByAssetTypePayload } from '$lib/echarts/historical-tvl';
import { createHistoricalTvlChartEndpoint } from '$lib/echarts/historical-tvl-chart-endpoint.server';
import { buildCurrentAssetTypeTvlSnapshot } from '$lib/echarts/historical-tvl-asset-type';

export const GET = createHistoricalTvlChartEndpoint(
	'historical-tvl-asset-type',
	buildHistoricalTvlByAssetTypePayload,
	({ vaults, generated_at }) => ({ current: buildCurrentAssetTypeTvlSnapshot(vaults, generated_at) })
);
