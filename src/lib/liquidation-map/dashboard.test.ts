import { expect, test } from 'vitest';
import { ALL_EXCHANGES, averageSeries, dashboardSchema, getExchanges, getHeatCeiling, sumSeries } from './dashboard';
import { createSampleDashboard } from './dashboard-sample';
import { liquidationMapCoins } from './schemas';

const panel = { binance: [1, 2, null], okx: [10, null, 30] };

test('adds exchanges up only where all of them have a value', () => {
	expect(sumSeries(panel, ALL_EXCHANGES, 3)).toEqual([11, null, null]);
	expect(sumSeries(panel, 'okx', 3)).toEqual([10, null, 30]);
});

test('an exchange without data is unknown, not zero', () => {
	expect(sumSeries(panel, 'gate', 3)).toEqual([null, null, null]);
	expect(sumSeries({}, ALL_EXCHANGES, 1)).toEqual([null]);
});

test('weights the average and leaves out exchanges without a weight', () => {
	const rates = { binance: [1], okx: [4], lighter: [100] };
	expect(averageSeries(rates, ALL_EXCHANGES, 1, { binance: [3], okx: [1] })).toEqual([1.75]);
	expect(averageSeries(rates, 'lighter', 1, { binance: [3], okx: [1] })).toEqual([100]);
	expect(averageSeries({ binance: [2], okx: [4] }, ALL_EXCHANGES, 1)).toEqual([3]);
});

test('one huge level does not set the colour scale', () => {
	const cells = Array.from({ length: 200 }, (_, step): [number, number, number] => [step, 0, 10]);
	expect(getHeatCeiling([...cells, [0, 1, 1_000_000]])).toBe(10);
	expect(getHeatCeiling([])).toBe(1);
});

test.each(liquidationMapCoins)('simulated %s data has the format of real data', (coin) => {
	const data = dashboardSchema.parse(createSampleDashboard(coin));
	expect(getExchanges(data)).toEqual(['binance', 'bybit', 'gate', 'hyperliquid', 'lighter', 'okx']);
	const panels = [data.liquidations.long, data.liquidations.short, data.netBuying, data.openInterest, data.funding];
	for (const values of [data.candles, ...panels.flatMap(Object.values)]) expect(values).toHaveLength(data.steps);
	for (const [step, row] of [...data.heat.levels, ...data.heat.orders]) {
		expect(step >= 0 && step < data.steps && row >= 0 && row < data.heat.rows).toBe(true);
	}
});
