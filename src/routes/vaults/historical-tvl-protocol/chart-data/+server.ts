import { buildHistoricalTvlByProtocolPayload } from '$lib/echarts/historical-tvl';
import { createHistoricalTvlChartEndpoint } from '$lib/echarts/historical-tvl-chart-endpoint.server';

export const GET = createHistoricalTvlChartEndpoint('historical-tvl-protocol', buildHistoricalTvlByProtocolPayload);
