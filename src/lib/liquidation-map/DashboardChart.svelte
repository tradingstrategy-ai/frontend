<!--
@component
Price chart with everything drawn on one timeline: liquidation levels or resting orders behind the candles,
executed liquidations as bubbles, today's levels at the right edge, and combined exchange data below.

@example

```svelte
	<DashboardChart {data} {map} layer="levels" exchange="all" />
```
-->
<script lang="ts">
	import { formatUsd } from '$lib/echarts/cumulative-tvl-apy';
	import { type EChartsStatic, loadECharts } from '$lib/echarts/runtime';
	import { chartFontFamily } from '$lib/scatter-plot/helpers';
	import { onMount } from 'svelte';
	import {
		type Dashboard,
		type HeatLayer,
		type Series,
		averageSeries,
		exchangeName,
		getHeatCeiling,
		sumSeries
	} from './dashboard';
	import { formatLevelPrice } from './helpers';
	import type { LiquidationMap, PriceLevel } from './schemas';

	interface Props {
		data: Dashboard;
		map: LiquidationMap;
		layer: HeatLayer;
		/** Exchange id, or `all`. */
		exchange: string;
	}

	let { data, map, layer, exchange }: Props = $props();

	const mobileWidth = 720;
	const themes = {
		light: { long: '#257de0', short: '#f47230', up: '#00915a', down: '#d6304a', line: '#6a4ce2', heat: [106, 76, 226] },
		dark: { long: '#338ced', short: '#e76624', up: '#24b574', down: '#f0566c', line: '#9887ef', heat: [168, 148, 255] }
	};
	/** Bubbles are drawn for the largest steps only; the panel below has all of them. */
	const maxBubbles = 40;

	let container = $state<HTMLDivElement | null>(null);
	let api = $state<EChartsStatic | null>(null);
	let chartError = $state<string | null>(null);
	let isMobile = $state(false);
	let colourMode = $state<'light' | 'dark'>('dark');

	let cells = $derived(layer === 'none' ? [] : data.heat[layer]);
	let ceiling = $derived(getHeatCeiling(cells));
	let panels = $derived({
		long: sumSeries(data.liquidations.long, exchange, data.steps),
		short: sumSeries(data.liquidations.short, exchange, data.steps),
		net: sumSeries(data.netBuying, exchange, data.steps),
		interest: sumSeries(data.openInterest, exchange, data.steps),
		funding: averageSeries(data.funding, exchange, data.steps, data.openInterest),
		longShare: averageSeries(data.longShare, exchange, data.steps)
	});

	const signed = (value: number) => `${value < 0 ? '-' : '+'}${formatUsd(Math.abs(value))}`;

	const timeFormat = new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'UTC'
	});
	const stepLabel = (step: number) => timeFormat.format(data.start + step * data.stepMs);

	/** Paint the heatmap once as a picture; tens of thousands of separate shapes would make the chart slow. */
	function paintHeat(): HTMLCanvasElement {
		const canvas = document.createElement('canvas');
		canvas.width = data.steps;
		canvas.height = data.heat.rows;
		const context = canvas.getContext('2d');
		if (!context) return canvas;
		const image = context.createImageData(canvas.width, canvas.height);
		const [red, green, blue] = themes[colourMode].heat;
		// books are always thick next to the price, which would hide the candles; levels are sparse and need lifting
		const strength = layer === 'orders' ? 1.4 : 0.6;
		for (const [step, row, value] of cells) {
			if (step < 0 || step >= data.steps || row < 0 || row >= data.heat.rows) continue;
			const offset = ((data.heat.rows - 1 - row) * data.steps + step) * 4;
			image.data.set(
				[red, green, blue, Math.round((layer === 'orders' ? 170 : 235) * Math.min(1, value / ceiling) ** strength)],
				offset
			);
		}
		context.putImageData(image, 0, 0);
		return canvas;
	}

	/** Group today's levels into the rows of the heatmap, so both share one scale. */
	function getProfile(long: keyof PriceLevel, short: keyof PriceLevel) {
		const { low, rowHeight, rows } = data.heat;
		const profile = Array.from({ length: rows }, (_, row) => [low + row * rowHeight, 0, 0]);
		for (const level of map.levels) {
			const bar = profile[Math.floor((level.price - low) / rowHeight)];
			if (!bar) continue;
			bar[1] += level[long];
			bar[2] += level[short];
		}
		return profile.filter(([, longs, shorts]) => longs + shorts > 0);
	}

	function row(label: string, value: string, strong = true): string {
		return `<div style="display: flex; justify-content: space-between; gap: 1.5rem;"><span style="color: #b6c2d1;">${label}</span><span style="font-weight: ${strong ? 700 : 400};">${value}</span></div>`;
	}

	function breakdown(series: Series, step: number, format: (value: number) => string): string {
		if (exchange !== 'all') return '';
		return Object.entries(series)
			.map(([name, values]) => [name, values[step]] as const)
			.filter((entry): entry is readonly [string, number] => entry[1] != null && entry[1] !== 0)
			.toSorted((left, right) => Math.abs(right[1]) - Math.abs(left[1]))
			.map(([name, value]) => row(`&nbsp;&nbsp;${exchangeName(name)}`, format(value), false))
			.join('');
	}

	function buildTooltip(step: number, panel: number): string {
		const candle = data.candles[step];
		const price = (value: number) => formatLevelPrice(value, map.mark / 10_000);
		const show = (value: number | null, format: (value: number) => string) =>
			value == null ? 'not yet saved' : format(value);
		const percent = (value: number) => `${value.toFixed(1)}%`;
		const rate = (value: number) => `${value.toFixed(4)}%`;
		return [
			`<div style="margin-bottom: 0.4rem; font-weight: 700;">${stepLabel(step)} UTC</div>`,
			candle ? row('Price', `${price(candle[0])} → ${price(candle[1])}`) : '',
			row('Longs liquidated', show(panels.long[step], formatUsd)),
			panel === 1 ? breakdown(data.liquidations.long, step, formatUsd) : '',
			row('Shorts liquidated', show(panels.short[step], formatUsd)),
			panel === 1 ? breakdown(data.liquidations.short, step, formatUsd) : '',
			row('Net buying', show(panels.net[step], signed)),
			panel === 2 ? breakdown(data.netBuying, step, signed) : '',
			row('Open interest', show(panels.interest[step], formatUsd)),
			panel === 3 ? breakdown(data.openInterest, step, formatUsd) : '',
			row('Funding, 8 hours', show(panels.funding[step], rate)),
			panel === 4 ? breakdown(data.funding, step, rate) : '',
			row('Accounts net long', show(panels.longShare[step], percent)),
			panel === 5 ? breakdown(data.longShare, step, percent) : ''
		].join('');
	} /** Text beside each panel that shows how much every exchange adds to it. */
	function getContributors(panel: number): string {
		const { liquidations, netBuying, openInterest, funding, longShare } = data;
		const list = (values: (readonly [string, number | null | undefined])[], format: (value: number) => string) =>
			values
				.filter((entry): entry is readonly [string, number] => entry[1] != null)
				.toSorted((left, right) => Math.abs(right[1]) - Math.abs(left[1]))
				.map(([name, value]) => `{name|${exchangeName(name)}}{value|${format(value)}}`)
				.join('\n');
		const latest = (series: Series) =>
			Object.entries(series).map(([name, values]) => [name, values.findLast((value) => value != null)] as const);
		const total = (...groups: Series[]) => {
			const totals: Record<string, number> = {};
			for (const [name, values] of groups.flatMap((group) => Object.entries(group))) {
				totals[name] = values.reduce<number>((sum, value) => sum + (value ?? 0), totals[name] ?? 0);
			}
			return Object.entries(totals);
		};
		const head = panel <= 2 ? '{head|Total for the period}\n' : '{head|Latest}\n';
		if (panel === 1) return head + list(total(liquidations.long, liquidations.short), formatUsd);
		if (panel === 2) return head + list(total(netBuying), signed);
		if (panel === 3) return head + list(latest(openInterest), formatUsd);
		if (panel === 4) return head + list(latest(funding), (value) => `${value.toFixed(4)}%`);
		return head + list(latest(longShare), (value) => `${value.toFixed(1)}%`);
	}

	function buildOption(textColour: string) {
		const theme = themes[colourMode];
		const { low, rowHeight, rows } = data.heat;
		const high = low + rowHeight * rows;
		const line = colourMode === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
		const text = { color: textColour, fontFamily: chartFontFamily, fontSize: 12 };
		const suffix = map.sample ? ' (simulated)' : '';

		const left = isMobile ? 8 : 12;
		const right = isMobile ? 62 : '31%';
		const mainHeight = isMobile ? 380 : 500;
		const panelHeight = 78;
		const panelGap = 44;
		const top = 30;
		const panelTop = (index: number) => top + mainHeight + 58 + (index - 1) * (panelHeight + panelGap);
		const profileGrids = isMobile
			? []
			: [
					{ top, height: mainHeight, left: '75%', width: '13%' },
					{ top, height: mainHeight, left: '89.5%', right: 8 }
				];
		const timeGrids = [
			{ top, height: mainHeight, left, right },
			...[1, 2, 3, 4, 5].map((index) => ({
				top: panelTop(index),
				height: panelHeight,
				left,
				right
			}))
		];
		const titles = [
			`${map.coin} price`,
			'Executed liquidations',
			'Net buying at market',
			'Open interest',
			'Funding rate, 8 hours',
			'Accounts net long'
		];
		const title = (value: string, titleTop: number, titleLeft: number | string, note = suffix) => ({
			text: value + note,
			top: titleTop,
			left: titleLeft,
			padding: 0,
			textStyle: { ...text, fontSize: 13, fontWeight: 700 }
		});
		const contributors = (index: number, titleTop: number) => ({
			text: getContributors(index),
			top: titleTop,
			left: '75%',
			padding: 0,
			textStyle: {
				...text,
				rich: {
					head: { ...text, fontWeight: 700, lineHeight: 20 },
					name: { ...text, width: 110, lineHeight: 17 },
					value: { ...text, width: 80, align: 'right', lineHeight: 17, fontWeight: 700 }
				}
			}
		});

		const categories = Array.from({ length: data.steps }, (_, step) => String(step));
		const priceAxis = (gridIndex: number, show: boolean) => ({
			type: 'value',
			gridIndex,
			position: 'right',
			min: low,
			max: high,
			axisLabel: {
				...text,
				show,
				showMinLabel: false,
				showMaxLabel: false,
				formatter: (value: number) => formatLevelPrice(value, map.mark / 1000)
			},
			splitLine: { lineStyle: { color: line } }
		});
		const formats = [
			formatUsd,
			formatUsd,
			signed,
			formatUsd,
			(value: number) => `${value.toFixed(3)}%`,
			(value: number) => `${value}%`
		];

		const bubbles = (['long', 'short'] as const).flatMap((side) =>
			panels[side].flatMap((value, step) => {
				const candle = data.candles[step];
				return value && candle ? [{ side, step, value, price: side === 'long' ? candle[2] : candle[3] }] : [];
			})
		);
		const shown = bubbles.toSorted((a, b) => b.value - a.value).slice(0, maxBubbles);
		const largest = shown[0]?.value ?? 1;
		const heat = paintHeat();

		const profileBars = (panel: number, long: keyof PriceLevel, short: keyof PriceLevel) => ({
			type: 'custom',
			xAxisIndex: 6 + panel,
			yAxisIndex: 6 + panel,
			encode: { x: [1, 2], y: 0 },
			tooltip: {
				formatter: ({ value }: { value: number[] }) =>
					`<strong>${formatLevelPrice(value[0], rowHeight)} to ${formatLevelPrice(value[0] + rowHeight, rowHeight)}</strong>` +
					row(panel === 0 ? 'Longs liquidated' : 'Stops closing longs', formatUsd(value[1])) +
					row(panel === 0 ? 'Shorts liquidated' : 'Stops closing shorts', formatUsd(value[2]))
			},
			data: getProfile(long, short),
			// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the ECharts runtime has no types here
			renderItem: (_: unknown, item: any) => {
				const [price, longs, shorts] = [item.value(0), item.value(1), item.value(2)];
				const bar = (from: number, to: number, fill: string) => {
					const [x, y] = item.coord([from, price + rowHeight]);
					const [x2, y2] = item.coord([to, price]);
					return {
						type: 'rect',
						shape: { x, y: y + 0.5, width: x2 - x, height: Math.max(1, y2 - y - 1) },
						style: { fill }
					};
				};
				return { type: 'group', children: [bar(0, longs, theme.long), bar(longs, longs + shorts, theme.short)] };
			}
		});
		const priceLine = {
			silent: true,
			symbol: 'none',
			lineStyle: { color: textColour, type: 'dashed', width: 1, opacity: 0.8 },
			data: [{ yAxis: map.mark }]
		};
		const lineSeries = (panel: number, values: (number | null)[]) => ({
			type: 'line',
			xAxisIndex: panel,
			yAxisIndex: panel,
			showSymbol: false,
			lineStyle: { color: theme.line, width: 2 },
			itemStyle: { color: theme.line },
			data: values
		});
		const barSeries = (panel: number, values: unknown[], colour?: string) => ({
			type: 'bar',
			xAxisIndex: panel,
			yAxisIndex: panel,
			stack: `panel-${panel}`,
			barCategoryGap: '15%',
			itemStyle: { color: colour },
			data: values
		});

		return {
			animation: false,
			backgroundColor: 'transparent',
			grid: [...timeGrids, ...profileGrids.map((grid) => ({ ...grid, tooltip: { trigger: 'item' } }))],
			title: [
				...titles.map((value, index) => title(value, index === 0 ? 0 : panelTop(index) - 22, left)),
				...(isMobile ? [] : [1, 2, 3, 4, 5].map((index) => contributors(index, panelTop(index) - 22))),
				...(isMobile ? [] : [title('Liquidations now', 0, '75%', ''), title('Stops now', 0, '89.5%', '')])
			],
			tooltip: {
				trigger: 'axis',
				confine: true,
				backgroundColor: '#111827',
				borderColor: '#1f2937',
				padding: 12,
				textStyle: { color: '#f8fafc', fontFamily: chartFontFamily, fontSize: 13 },
				axisPointer: { type: 'cross', label: { show: false }, crossStyle: { color: textColour, opacity: 0.5 } },
				formatter: (params: { dataIndex: number; axisIndex: number }[]) =>
					params.length ? buildTooltip(params[0].dataIndex, params[0].axisIndex) : ''
			},
			axisPointer: { link: [{ xAxisIndex: [0, 1, 2, 3, 4, 5] }] },
			xAxis: [
				...timeGrids.map((_, gridIndex) => ({
					type: 'category',
					gridIndex,
					data: categories,
					axisTick: { show: false },
					axisLine: { onZero: false, lineStyle: { color: line } },
					axisLabel: {
						...text,
						show: gridIndex === 0 || gridIndex === 5,
						interval: (step: number) => step % (isMobile ? 96 : 32) === 16,
						formatter: (value: string) => stepLabel(Number(value))
					}
				})),
				...profileGrids.map((_, index) => ({
					type: 'value',
					gridIndex: 6 + index,
					splitNumber: 2,
					axisLabel: { ...text, hideOverlap: true, showMaxLabel: false, formatter: formatUsd },
					splitLine: { lineStyle: { color: line } }
				}))
			],
			yAxis: [
				priceAxis(0, true),
				...[1, 2, 3, 4, 5].map((gridIndex) => ({
					type: 'value',
					gridIndex,
					position: 'right',
					scale: gridIndex === 3 || gridIndex === 5,
					splitNumber: 2,
					axisLabel: { ...text, hideOverlap: true, formatter: formats[gridIndex] },
					splitLine: { lineStyle: { color: line } }
				})),
				...profileGrids.map((_, index) => priceAxis(6 + index, false))
			],
			series: [
				{
					type: 'custom',
					silent: true,
					clip: true,
					z: 1,
					data: cells.length ? [[0, low]] : [],
					// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the ECharts runtime has no types here
					renderItem: (_: unknown, item: any) => {
						const [x, y] = item.coord([0, high]);
						const [x2, y2] = item.coord([data.steps - 1, low]);
						const band = item.size([1, 0])[0];
						return {
							type: 'image',
							style: { image: heat, x: x - band / 2, y, width: x2 - x + band, height: y2 - y }
						};
					}
				},
				{
					type: 'candlestick',
					z: 2,
					data: data.candles.map((candle) => candle ?? '-'),
					itemStyle: { color: theme.up, borderColor: theme.up, color0: theme.down, borderColor0: theme.down },
					markLine: {
						...priceLine,
						label: {
							...text,
							position: 'insideStartTop',
							fontWeight: 700,
							formatter: `Price ${formatLevelPrice(map.mark, map.mark / 10_000)}`
						}
					}
				},
				...(['long', 'short'] as const).map((side) => ({
					type: 'scatter',
					silent: true,
					z: 3,
					itemStyle: { color: theme[side], opacity: 0.55, borderColor: textColour, borderWidth: 1 },
					symbolSize: (value: number[]) => 5 + 23 * Math.sqrt(value[2] / largest),
					data: shown.filter((item) => item.side === side).map((item) => [item.step, item.price, item.value])
				})),
				barSeries(1, panels.long, theme.long),
				barSeries(1, panels.short, theme.short),
				barSeries(
					2,
					panels.net.map((value) => ({ value, itemStyle: { color: (value ?? 0) < 0 ? theme.down : theme.up } }))
				),
				lineSeries(3, panels.interest),
				lineSeries(4, panels.funding),
				lineSeries(5, panels.longShare),
				...(isMobile
					? []
					: [
							{
								...profileBars(0, 'longLiquidations', 'shortLiquidations'),
								markLine: { ...priceLine, label: { show: false } }
							},
							{ ...profileBars(1, 'longStops', 'shortStops'), markLine: { ...priceLine, label: { show: false } } }
						])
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
		return () => themeObserver.disconnect();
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
		const instance = api.init(container);
		instance.setOption(buildOption(getComputedStyle(container).color));
		// the page may still be laid out while the chart is created
		const frame = requestAnimationFrame(() => instance.resize());
		return () => {
			cancelAnimationFrame(frame);
			instance.dispose();
		};
	});
</script>

<div class="dashboard-chart" style:--heat="rgb({themes[colourMode].heat.join(' ')})">
	<ul class="legend">
		<li><span class="swatch" style:background={themes[colourMode].long}></span>Longs</li>
		<li><span class="swatch" style:background={themes[colourMode].short}></span>Shorts</li>
		<li><span class="bubble"></span>Largest executed liquidations</li>
		{#if layer !== 'none'}
			<li>
				{layer === 'levels' ? 'Would be liquidated' : 'Resting orders'}
				<span class="scale"></span>
				{formatUsd(ceiling * 1000)}+ per level
			</li>
		{/if}
	</ul>
	{#if chartError}
		<p role="alert">{chartError}</p>
	{/if}
	<div
		class={['surface', isMobile && 'mobile']}
		bind:this={container}
		role="img"
		aria-label="{map.coin} price with liquidation levels, executed liquidations and combined exchange data. The largest levels are listed in the table below."
	></div>
</div>

<style>
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		margin: 0 0 1rem;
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
	}

	.bubble {
		width: 0.75rem;
		height: 0.75rem;
		border: 1px solid currentColor;
		border-radius: 50%;
	}

	.scale {
		width: 5rem;
		height: 0.75rem;
		border-radius: 2px;
		background: linear-gradient(to right, transparent, var(--heat));
	}

	.surface {
		width: 100%;
		height: 1210px;
		color: var(--c-text);

		&.mobile {
			height: 1090px;
		}
	}
</style>
