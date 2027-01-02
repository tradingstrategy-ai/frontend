import { cleanup, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ProtocolMiniChartPoint } from '$lib/echarts/protocol-mini-chart';
import { loadECharts } from '$lib/echarts/runtime';
import VaultGroupMiniChart from './VaultGroupMiniChart.svelte';

vi.mock('$lib/echarts/runtime');

interface ChartOption {
	visualMap: { seriesIndex: number };
	series: { name: string; lineStyle: { type?: number[]; color?: string }; data: unknown[] }[];
	tooltip: { formatter: (params: { axisValueLabel: string }[]) => string };
}

const setOption = vi.fn<(option: unknown) => void>();

/** Render the chart with the given points and return the option passed to ECharts. */
async function renderChart(points: ProtocolMiniChartPoint[]) {
	const payload = { points, meta: { vaultCount: 2 } };
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payload))));
	render(VaultGroupMiniChart, { title: 'Test vaults', dataUrl: '/chart-data.bin' });
	await waitFor(() => expect(setOption).toHaveBeenCalled());
	return setOption.mock.lastCall?.[0] as ChartOption;
}

function getLegendLabels() {
	const legend = screen.getByRole('list', { name: 'Chart legend' });
	return within(legend)
		.getAllByRole('listitem')
		.map((item) => item.textContent?.trim());
}

describe('VaultGroupMiniChart', () => {
	beforeEach(() => {
		setOption.mockReset();
		vi.stubGlobal(
			'ResizeObserver',
			class {
				observe() {}
				disconnect() {}
			}
		);
		vi.mocked(loadECharts).mockResolvedValue({
			init: () => ({ setOption, resize() {}, dispose() {}, on() {}, off() {} }),
			getInstanceByDom: () => undefined,
			graphic: { LinearGradient: class {} }
		});
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	test('draws the mean and a dashed median, without null points', async () => {
		const option = await renderChart([
			{ date: '2026-12-01', tvl: 100, apy: null, apyMedian: null },
			{ date: '2026-12-02', tvl: 100, apy: 0.01, apyMedian: 0.07 },
			{ date: '2026-12-03', tvl: 100, apy: -0.02, apyMedian: 0.06 }
		]);

		expect(option.series.map(({ name }) => name)).toEqual(['TVL', 'Mean', 'Median']);
		expect(option.series[option.visualMap.seriesIndex].name).toBe('Mean');
		expect(option.series[1].data).toEqual([['2026-12-02', 0.01], ['2026-12-03', -0.02]]); // prettier-ignore
		expect(option.series[2].data).toEqual([['2026-12-02', 0.07], ['2026-12-03', 0.06]]); // prettier-ignore
		expect(option.series[2].lineStyle).toMatchObject({ type: [5, 4], color: '#c026d3' });
		expect(getLegendLabels()).toEqual(['TVL', 'Mean', 'Median']);

		const tooltip = option.tooltip.formatter([{ axisValueLabel: '2026-12-03' }]);
		expect(tooltip).toContain('<span>Mean 1-month ann. return</span><strong>-2.0%</strong>');
		expect(tooltip).toContain('<span>Median 1-month ann. return</span><strong>6.0%</strong>');
		expect(tooltip).toContain('The mean is the average return per dollar invested.');
		expect(option.tooltip.formatter([{ axisValueLabel: '2026-12-01' }])).toContain('<strong>n/a</strong>');
	});

	test('leaves the median out when a cached payload does not have it', async () => {
		const option = await renderChart([
			{ date: '2026-12-02', tvl: 100, apy: 0.01 },
			{ date: '2026-12-03', tvl: 100, apy: 0.02 }
		]);

		expect(option.series.map(({ name }) => name)).toEqual(['TVL', 'Mean']);
		expect(getLegendLabels()).toEqual(['TVL', 'Mean']);
		expect(option.tooltip.formatter([{ axisValueLabel: '2026-12-03' }])).not.toMatch(/median/i);
	});

	test('draws TVL alone when no day has an eligible return', async () => {
		const option = await renderChart([{ date: '2026-12-02', tvl: 100, apy: null, apyMedian: null }]);

		expect(option.series.map(({ data }) => data.length)).toEqual([1, 0]);
		expect(getLegendLabels()).toEqual(['TVL']);
	});
});
