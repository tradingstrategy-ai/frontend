<!--
@component
Liquidations and stops by price as two horizontal bar charts that share a price axis. They are drawn side
by side, and never added up, because one position can appear in both.

@example

```svelte
	<LiquidationMapChart {map} range={0.1} />
```
-->
<script lang="ts">
	import { formatUsd } from '$lib/echarts/cumulative-tvl-apy';
	import { type EChartsInstance, type EChartsStatic, loadECharts } from '$lib/echarts/runtime';
	import { chartFontFamily } from '$lib/scatter-plot/helpers';
	import { onMount } from 'svelte';
	import { formatLevelPrice, groupLevels } from './helpers';
	import type { LiquidationMap, PriceLevel } from './schemas';

	interface Props {
		map: LiquidationMap;
		/** Distance from the market price to show, e.g. `0.1` for 10%. */
		range: number;
	}

	let { map, range }: Props = $props();

	type Column = Exclude<keyof PriceLevel, 'price'>;

	const mobileWidth = 640;
	const colours = {
		light: { long: '#257de0', short: '#f47230' },
		dark: { long: '#338ced', short: '#e76624' }
	};

	let container = $state<HTMLDivElement | null>(null);
	let api = $state<EChartsStatic | null>(null);
	let chartError = $state<string | null>(null);
	let isMobile = $state(false);
	let colourMode = $state<'light' | 'dark'>('dark');

	let grouped = $derived(groupLevels(map.levels, map.mark, range));

	function buildTooltip(index: number): string {
		const bar = grouped.bars[index];
		if (!bar) return '';
		const row = (label: string, value: number) =>
			`<div style="display: flex; justify-content: space-between; gap: 1.5rem;"><span>${label}</span><strong>${formatUsd(value)}</strong></div>`;
		const distance = ((bar.price + grouped.width / 2) / map.mark - 1) * 100;
		return [
			`<div style="margin-bottom: 0.4rem; font-weight: 700;">${formatLevelPrice(bar.price, grouped.width)} to ${formatLevelPrice(bar.price + grouped.width, grouped.width)}</div>`,
			`<div style="margin-bottom: 0.4rem; color: #94a3b8;">${distance > 0 ? '+' : ''}${distance.toFixed(1)}% from price</div>`,
			row('Longs liquidated', bar.longLiquidations),
			row('Shorts liquidated', bar.shortLiquidations),
			row('Stops closing longs', bar.longStops),
			row('Stops closing shorts', bar.shortStops)
		].join('');
	}

	function buildOption(textColour: string) {
		const { bars, width } = grouped;
		const { long, short } = colours[colourMode];
		const muted = `color-mix(in srgb, ${textColour} 14%, transparent)`;
		const gridLine = colourMode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
		const markIndex = bars.findIndex((bar) => map.mark < bar.price + width);
		const text = { color: textColour, fontFamily: chartFontFamily, fontSize: 13 };

		const grids = isMobile
			? [
					{ top: 34, height: 330, left: 70, right: 20 },
					{ top: 446, height: 330, left: 70, right: 20 }
				]
			: [
					{ top: 40, bottom: 40, left: 84, width: '52%' },
					{ top: 40, bottom: 40, left: '66%', right: 28 }
				];
		// the label is part of the picture, so a screenshot of simulated data cannot be mistaken for real data
		const titles = ['Liquidations', 'Stops'].map((title) => (map.sample ? `${title} (simulated)` : title));

		const series = (name: string, column: Column, colour: string, panel: number, withMark = false) => ({
			name,
			type: 'bar',
			stack: `panel-${panel}`,
			xAxisIndex: panel,
			yAxisIndex: panel,
			barCategoryGap: '18%',
			itemStyle: { color: colour, borderRadius: [0, 2, 2, 0] },
			data: bars.map((bar) => bar[column]),
			...(withMark && {
				markLine: {
					silent: true,
					symbol: 'none',
					lineStyle: { color: textColour, type: 'dashed', width: 1 },
					label: {
						...text,
						position: 'insideEndTop',
						fontWeight: 700,
						formatter: `Price ${formatLevelPrice(map.mark, map.mark / 10_000)}`
					},
					data: [{ yAxis: markIndex }]
				}
			})
		});

		return {
			animationDuration: 250,
			backgroundColor: 'transparent',
			grid: grids,
			title: titles.map((title, panel) => ({
				text: title,
				left: isMobile ? 70 : panel === 0 ? 84 : '66%',
				top: isMobile ? (panel === 0 ? 0 : 412) : 4,
				padding: 0,
				textStyle: { ...text, fontSize: 16, fontWeight: 700 }
			})),
			tooltip: {
				trigger: 'axis',
				confine: true,
				backgroundColor: '#111827',
				borderColor: '#1f2937',
				padding: 12,
				textStyle: { color: '#f8fafc', fontFamily: chartFontFamily, fontSize: 14 },
				axisPointer: { type: 'shadow', shadowStyle: { color: gridLine } },
				formatter: (params: { dataIndex: number }[]) => buildTooltip(params[0]?.dataIndex ?? -1)
			},
			axisPointer: { link: [{ yAxisIndex: 'all' }] },
			xAxis: grids.map((_, gridIndex) => ({
				type: 'value',
				gridIndex,
				splitNumber: isMobile ? 3 : 4,
				axisLabel: { ...text, hideOverlap: true, formatter: formatUsd },
				splitLine: { lineStyle: { color: gridLine } }
			})),
			yAxis: grids.map((_, gridIndex) => ({
				type: 'category',
				gridIndex,
				data: bars.map((bar) => formatLevelPrice(bar.price, width)),
				axisTick: { show: false },
				axisLine: { lineStyle: { color: muted } },
				axisLabel: { ...text, show: isMobile || gridIndex === 0, interval: 5 }
			})),
			series: [
				series('Longs', 'longLiquidations', long, 0, true),
				series('Shorts', 'shortLiquidations', short, 0),
				series('Longs', 'longStops', long, 1, true),
				series('Shorts', 'shortStops', short, 1)
			]
		};
	}

	onMount(() => {
		const readTheme = () => {
			colourMode = document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark';
		};
		readTheme();
		const themeObserver = new MutationObserver(readTheme);
		themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
		loadECharts().then(
			(loaded) => (api = loaded),
			(cause) => (chartError = cause instanceof Error ? cause.message : 'Failed to load the chart.')
		);

		return () => {
			themeObserver.disconnect();
		};
	});

	$effect(() => {
		if (!container) return;
		const element = container;
		const observer = new ResizeObserver(([entry]) => {
			isMobile = entry.contentRect.width < mobileWidth;
			api?.getInstanceByDom(element)?.resize();
		});
		observer.observe(element);
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!api || !container) return;
		const instance: EChartsInstance = api.init(container);
		instance.setOption(buildOption(getComputedStyle(container).color));
		// the page may still be laid out while the chart is created
		const frame = requestAnimationFrame(() => instance.resize());
		return () => {
			cancelAnimationFrame(frame);
			instance.dispose();
		};
	});
</script>

<div class="liquidation-map-chart">
	<ul class="legend">
		<li><span class="swatch long"></span>Longs</li>
		<li><span class="swatch short"></span>Shorts</li>
	</ul>
	{#if chartError}
		<p role="alert">{chartError}</p>
	{/if}
	<div
		class={['surface', isMobile && 'mobile']}
		bind:this={container}
		role="img"
		aria-label="{map.coin} liquidations and stops by price. The largest levels are listed in the table below."
	></div>
</div>

<style>
	.legend {
		display: flex;
		gap: 1.25rem;
		margin: 0 0 0.75rem;
		padding: 0;
		list-style: none;
		font: var(--f-ui-sm-medium);

		li {
			display: flex;
			align-items: center;
			gap: 0.5rem;
		}
	}

	.swatch {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 2px;

		&.long {
			background: #338ced;
		}

		&.short {
			background: #e76624;
		}
	}

	.surface {
		width: 100%;
		height: 680px;
		color: var(--c-text);

		&.mobile {
			height: 820px;
		}
	}
</style>
