<!--
@component
Compact dual-axis chart for vault group detail pages.

Shows historical group TVL as an area series, with the TVL-weighted mean (solid)
and median (dashed) of the vaults' annualised returns as line series. A few large
losses can dominate the mean; the median shows whether the typical return moved
too. The latest return points match the table's net-over-gross metric where
available. The median is left out when the payload has none, as in responses
cached before the field was added. Only vaults eligible for the group chart (not
blacklisted, above minimum TVL, within the default risk filter) are included —
the tooltip states the included vault count.

@example

```svelte
	<VaultGroupMiniChart title="All Spark vaults" dataUrl="/vaults/protocols/spark/chart-data.bin" />
```
-->
<script lang="ts">
	import { base, resolve } from '$app/paths';
	import Alert from '$lib/components/Alert.svelte';
	import Spinner from '$lib/components/Spinner.svelte';
	import { formatRate, formatUsd } from '$lib/echarts/cumulative-tvl-apy';
	import type { ProtocolMiniChartPayload } from '$lib/echarts/protocol-mini-chart';
	import { type EChartsStatic, loadECharts } from '$lib/echarts/runtime';
	import { whenVisibleAndIdle } from '$lib/helpers/when-visible-and-idle';
	import { chartFontFamily } from '$lib/scatter-plot/helpers';
	import { MIN_TVL_THRESHOLD } from '$lib/top-vaults/helpers';
	import { onMount, tick } from 'svelte';

	interface Props {
		title: string;
		dataUrl: string;
		compareLabel?: string;
		compareHref?: string;
		/** Names the return period in the tooltip; prefixed with "Mean" and "Median" */
		returnTooltipLabel?: string;
		returnWindowLabel?: string;
		returnHistoryMonthsRequired?: number;
		emptyDataSubject?: string;
	}

	interface TooltipParam {
		axisValueLabel?: string;
	}

	let {
		title,
		dataUrl,
		compareLabel,
		compareHref,
		returnTooltipLabel = '1-month ann. return',
		returnWindowLabel = 'trailing 1-month',
		returnHistoryMonthsRequired,
		emptyDataSubject = 'Chart data'
	}: Props = $props();

	let chartContainer = $state<HTMLDivElement | null>(null);
	let root: HTMLDivElement;
	let chartInstance = $state<ReturnType<EChartsStatic['init']> | null>(null);
	let echartsApi = $state<EChartsStatic | null>(null);
	let resizeObserver = $state<ResizeObserver | null>(null);
	let runtimeReady = $state(false);
	let dataLoading = $state(true);
	let chartData = $state<ProtocolMiniChartPayload | null>(null);
	let chartError = $state<string | null>(null);
	let loadedDataUrl = $state<string | null>(null);

	const tvlColour = '#3b82f6';
	const returnUpColour = '#22c55e';
	const returnDownColour = '#ef4444';
	// stays distinguishable from the three colours above with colour-blind vision, together with the dashes
	const medianColour = '#c026d3';
	const axisTextColour = '#d5deea';
	const gridColour = 'rgba(148, 163, 184, 0.18)';
	const axisFontSize = 12;
	const daysPerMonth = 30;
	const millisecondsPerDay = 24 * 60 * 60 * 1000;

	let points = $derived(chartData?.points ?? []);
	let hasPoints = $derived(points.length > 0);
	let meanSeries = $derived(getReturnSeries('apy'));
	let medianSeries = $derived(getReturnSeries('apyMedian'));
	let hasReturnLine = $derived(meanSeries.length >= 2);
	let hasMedianLine = $derived(medianSeries.length >= 2);
	let availableHistoryMonths = $derived.by(() => {
		const firstDate = Date.parse(`${points[0]?.date}T00:00:00Z`);
		const lastDate = Date.parse(`${points.at(-1)?.date}T00:00:00Z`);
		if (!Number.isFinite(firstDate) || !Number.isFinite(lastDate)) return 0;

		const availableDays = Math.floor((lastDate - firstDate) / millisecondsPerDay);
		return Math.floor(availableDays / daysPerMonth);
	});
	let showInsufficientReturnHistory = $derived(
		hasPoints &&
			returnHistoryMonthsRequired != null &&
			returnHistoryMonthsRequired > 0 &&
			availableHistoryMonths < returnHistoryMonthsRequired &&
			!hasReturnLine
	);
	let requiredHistoryLabel = $derived(
		returnHistoryMonthsRequired === 3
			? 'Three months'
			: `${returnHistoryMonthsRequired} month${returnHistoryMonthsRequired === 1 ? '' : 's'}`
	);
	let availableHistoryLabel = $derived(
		availableHistoryMonths < 1
			? 'less than one month'
			: `only ${availableHistoryMonths} month${availableHistoryMonths === 1 ? '' : 's'}`
	);

	/**
	 * [date, value] pairs with nulls dropped — the sign-based visualMap cannot handle
	 * null points (ECharts throws while splitting the line into segments)
	 */
	function getReturnSeries(field: 'apy' | 'apyMedian') {
		return points.flatMap((point): [string, number][] => {
			const value = point[field];
			return value == null ? [] : [[point.date, value]];
		});
	}

	function formatDateLabel(value: string) {
		const date = new Date(`${value}T00:00:00Z`);
		return new Intl.DateTimeFormat('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		}).format(date);
	}

	function formatAxisDate(value: string) {
		const date = new Date(`${value}T00:00:00Z`);
		return new Intl.DateTimeFormat('en-GB', {
			month: 'short',
			year: '2-digit'
		}).format(date);
	}

	function formatReturn(value: number | null | undefined) {
		return formatRate(value == null ? null : value * 100, 1);
	}

	function withAlpha(colour: string, alpha: number) {
		const hex = colour.replace('#', '');
		const red = Number.parseInt(hex.slice(0, 2), 16);
		const green = Number.parseInt(hex.slice(2, 4), 16);
		const blue = Number.parseInt(hex.slice(4, 6), 16);
		return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
	}

	function resolveDataUrl(url: string) {
		if (/^https?:\/\//.test(url)) return url;
		return `${base}${url}`;
	}

	function resolveHref(url: string) {
		if (/^https?:\/\//.test(url)) return url;
		return `${base}${url}`;
	}

	function buildTooltipRow(label: string, value: string) {
		return `<div style="color: #d5deea; font-family: ${chartFontFamily}; display: flex; justify-content: space-between; gap: 1rem;"><span>${label}</span><strong>${value}</strong></div>`;
	}

	function buildTooltip(params: TooltipParam[]) {
		const date = params[0]?.axisValueLabel ?? '';
		const point = points.find((candidate) => candidate.date === date);
		const hasMedian = medianSeries.length > 0;
		const vaultCount = chartData?.meta.vaultCount;
		const tvlLabel = vaultCount ? `Total TVL across ${vaultCount} vault${vaultCount === 1 ? '' : 's'}` : 'Total TVL';
		const medianExplanation = hasMedian
			? ' The mean is the average return per dollar invested. At least half of the TVL with a return is in vaults at or above the median.'
			: '';

		return [
			`<div style="margin-bottom: 0.35rem; color: #ffffff; font-family: ${chartFontFamily}; font-weight: 700;">${formatDateLabel(date)}</div>`,
			buildTooltipRow(tvlLabel, point ? formatUsd(point.tvl) : 'n/a'),
			buildTooltipRow(`Mean ${returnTooltipLabel}`, formatReturn(point?.apy)),
			hasMedian ? buildTooltipRow(`Median ${returnTooltipLabel}`, formatReturn(point?.apyMedian)) : '',
			`<div style="width: 0; min-width: 100%; white-space: normal; overflow-wrap: anywhere; margin-top: 0.45rem; color: #94a3b8; font-family: ${chartFontFamily}; font-size: 0.78rem; line-height: 1.35;">Returns are annualised from each vault's ${returnWindowLabel} share-price return and weighted by TVL.${medianExplanation} The latest point uses the table's net-over-gross returns where available.</div>`
		].join('');
	}

	function destroyChart() {
		resizeObserver?.disconnect();
		resizeObserver = null;
		chartInstance?.dispose();
		chartInstance = null;
	}

	function attachResizeHandling() {
		resizeObserver?.disconnect();
		if (!chartContainer || !chartInstance) return;

		resizeObserver = new ResizeObserver(() => chartInstance?.resize());
		resizeObserver.observe(chartContainer);
	}

	function renderChart() {
		if (!chartContainer || !echartsApi || !hasPoints) return;

		const existingInstance = echartsApi.getInstanceByDom(chartContainer);
		existingInstance?.dispose();
		destroyChart();

		const dates = points.map((point) => point.date);
		const tvlSeries = points.map((point) => point.tvl);

		chartInstance = echartsApi.init(chartContainer);
		chartInstance.setOption({
			animationDuration: 300,
			animationEasing: 'quadraticOut',
			backgroundColor: 'transparent',
			color: [tvlColour, returnUpColour, medianColour],
			// colour the mean line (series 1) by sign: green above zero, red at/below zero;
			// pieces need finite bounds — open-ended pieces crash the ECharts line
			// gradient renderer ("Cannot read properties of undefined (reading 'coord')")
			visualMap: {
				show: false,
				seriesIndex: 1,
				dimension: 1,
				pieces: [
					{ gt: 0, lte: 1e9, color: returnUpColour },
					{ gt: -1e9, lte: 0, color: returnDownColour }
				],
				outOfRange: { color: returnUpColour }
			},
			grid: {
				top: 8,
				right: 8,
				bottom: 28,
				left: 8,
				containLabel: true
			},
			// the legend is in the markup, as ECharts cannot show the mean's two colours
			legend: {
				show: false
			},
			tooltip: {
				trigger: 'axis',
				appendToBody: true,
				axisPointer: {
					type: 'line',
					lineStyle: { color: 'rgba(248, 250, 252, 0.35)' }
				},
				backgroundColor: '#111827',
				borderColor: '#1f2937',
				borderWidth: 1,
				confine: true,
				padding: 10,
				textStyle: {
					color: '#f8fafc',
					fontFamily: chartFontFamily,
					fontSize: 13,
					lineHeight: 19
				},
				formatter: (params: TooltipParam[]) => buildTooltip(params)
			},
			xAxis: {
				type: 'category',
				boundaryGap: false,
				data: dates,
				axisLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.4)' } },
				axisTick: { show: true, alignWithLabel: true, lineStyle: { color: 'rgba(148, 163, 184, 0.35)' } },
				axisLabel: {
					color: axisTextColour,
					fontFamily: chartFontFamily,
					fontSize: axisFontSize,
					hideOverlap: true,
					margin: 8,
					formatter: (value: string) => formatAxisDate(value)
				},
				splitLine: { show: false }
			},
			yAxis: [
				{
					type: 'value',
					min: 0,
					axisLine: { show: true, lineStyle: { color: withAlpha(tvlColour, 0.65) } },
					axisTick: { show: true, lineStyle: { color: withAlpha(tvlColour, 0.45) } },
					axisLabel: {
						color: axisTextColour,
						fontFamily: chartFontFamily,
						fontSize: axisFontSize,
						formatter: (value: number) => formatUsd(value)
					},
					splitLine: { lineStyle: { color: gridColour } }
				},
				{
					type: 'value',
					position: 'right',
					axisLine: { show: true, lineStyle: { color: withAlpha(returnUpColour, 0.75) } },
					axisTick: { show: true, lineStyle: { color: withAlpha(returnUpColour, 0.48) } },
					axisLabel: {
						color: axisTextColour,
						fontFamily: chartFontFamily,
						fontSize: axisFontSize,
						formatter: (value: number) => formatReturn(value)
					},
					splitLine: { show: false }
				}
			],
			series: [
				{
					name: 'TVL',
					type: 'line',
					yAxisIndex: 0,
					showSymbol: false,
					symbol: 'circle',
					symbolSize: 4,
					lineStyle: { width: 1.5, color: tvlColour },
					itemStyle: { color: tvlColour },
					areaStyle: {
						opacity: 1,
						color: new echartsApi.graphic.LinearGradient(0, 0, 0, 1, [
							{ offset: 0, color: withAlpha(tvlColour, 0.36) },
							{ offset: 1, color: withAlpha(tvlColour, 0.04) }
						])
					},
					data: tvlSeries
				},
				{
					name: 'Mean',
					type: 'line',
					yAxisIndex: 1,
					showSymbol: false,
					connectNulls: true,
					symbol: 'circle',
					symbolSize: 4,
					// line colour comes from the sign-based visualMap above
					lineStyle: { width: 2 },
					data: meanSeries
				},
				...(medianSeries.length > 0
					? [
							{
								name: 'Median',
								type: 'line',
								yAxisIndex: 1,
								showSymbol: false,
								symbol: 'circle',
								symbolSize: 4,
								lineStyle: { width: 2, type: [5, 4], color: medianColour },
								itemStyle: { color: medianColour },
								data: medianSeries
							}
						]
					: [])
			]
		});

		attachResizeHandling();
	}

	async function fetchChartData(url: string) {
		dataLoading = true;
		chartError = null;

		try {
			const response = await fetch(resolveDataUrl(url), { cache: 'no-store' });
			if (!response.ok) throw new Error('Failed to load protocol chart data.');
			chartData = (await response.json()) as ProtocolMiniChartPayload;
			loadedDataUrl = url;
		} catch (error) {
			chartError = error instanceof Error ? error.message : 'Failed to load protocol chart data.';
		} finally {
			dataLoading = false;
		}
	}

	onMount(() => {
		let disposed = false;
		const abort = new AbortController();

		(async () => {
			try {
				// The data request starts at once; loading and drawing ECharts (the largest script
				// cost on hub pages) waits until the chart is near the viewport and the browser is
				// idle, so it does not compete with hydration. The spinner keeps the space reserved.
				const runtime = whenVisibleAndIdle(root, { signal: abort.signal }).then(loadECharts);
				const [api] = await Promise.all([runtime, fetchChartData(dataUrl)]);
				if (disposed) return;

				echartsApi = api;
				runtimeReady = true;
				await tick();
				if (disposed) return;

				renderChart();
			} catch (error) {
				if (disposed) return;
				chartError = error instanceof Error ? error.message : 'Failed to initialise protocol chart.';
				dataLoading = false;
			}
		})();

		return () => {
			disposed = true;
			abort.abort();
			destroyChart();
		};
	});

	$effect(() => {
		dataUrl;
		if (runtimeReady && loadedDataUrl !== dataUrl) void fetchChartData(dataUrl);
	});

	$effect(() => {
		chartData;
		dataLoading;
		chartError;
		if (!runtimeReady || !echartsApi || !chartContainer || dataLoading || chartError || !hasPoints) return;

		let cancelled = false;
		void tick().then(() => {
			if (!cancelled) renderChart();
		});

		return () => {
			cancelled = true;
		};
	});
</script>

<div class="protocol-mini-chart" data-testid="vault-group-mini-chart" bind:this={root}>
	<header>
		<p>{title}</p>
		<!-- every item is shown while loading, so the legend does not shift the chart when data arrives -->
		{#if dataLoading || (hasPoints && !chartError)}
			<ul class="legend" aria-label="Chart legend">
				<li>
					<svg viewBox="0 0 20 8" aria-hidden="true">
						<rect width="20" height="8" fill={tvlColour} fill-opacity="0.36" />
						<path d="M0 1h20" stroke={tvlColour} />
					</svg>
					TVL
				</li>
				{#if dataLoading || hasReturnLine}
					<li>
						<svg viewBox="0 0 20 8" aria-hidden="true">
							<path d="M0 4h10" stroke={returnUpColour} />
							<path d="M10 4h10" stroke={returnDownColour} />
						</svg>
						Mean
					</li>
				{/if}
				{#if dataLoading || hasMedianLine}
					<li>
						<svg viewBox="0 0 20 8" aria-hidden="true">
							<path d="M0 4h20" stroke={medianColour} stroke-dasharray="5 2.5" />
						</svg>
						Median
					</li>
				{/if}
			</ul>
		{/if}
	</header>

	<div class="chart-surface">
		{#if dataLoading}
			<div class="chart-state">
				<Spinner />
			</div>
		{:else if chartError}
			<div class="chart-state">
				<p>{chartError}</p>
			</div>
		{:else if !hasPoints}
			<div class="chart-state">
				<p>
					{emptyDataSubject} is not displayed yet because
					{#if chartData?.meta.vaultCount === 0}
						no vaults meet the chart’s eligibility requirements: at least {formatUsd(MIN_TVL_THRESHOLD)}
						TVL, a known protocol and the default risk limits.
					{:else}
						historical data is not yet available for eligible vaults.
					{/if}
					For any questions, contact us on <a href={resolve('/community')}>Discord</a>.
				</p>
			</div>
		{:else}
			<div bind:this={chartContainer} class="chart-canvas"></div>
		{/if}
	</div>

	{#if showInsufficientReturnHistory}
		<Alert size="xs" status="info">
			{requiredHistoryLabel} of data are required to display rolling returns, and we have {availableHistoryLabel}.
		</Alert>
	{/if}

	{#if compareLabel && compareHref}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolveHref() prefixes the base path itself -->
		<a class="compare-link" href={resolveHref(compareHref)}>{compareLabel}</a>
	{/if}
</div>

<style>
	.protocol-mini-chart {
		display: grid;
		/* chart surface absorbs any extra height when stretched to match sibling content */
		grid-template-rows: auto 1fr auto auto;
		gap: 0.5rem;
		min-height: 17rem;
		padding: 0.875rem;
		border: 1px solid color-mix(in srgb, var(--c-box-4), var(--c-text-light) 14%);
		border-radius: var(--radius-md);
		background:
			linear-gradient(180deg, color-mix(in srgb, var(--c-box-2), transparent 6%), var(--c-box-1)), var(--c-box-1);
		box-shadow: var(--shadow-sm);
	}

	header {
		display: grid;
		gap: 0.375rem;

		p {
			margin: 0;
			color: var(--c-text);
			font: var(--f-ui-sm-medium);
		}
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--c-text-light);
		font: var(--f-ui-xs-medium);

		li {
			display: flex;
			align-items: center;
			gap: 0.375rem;
		}

		svg {
			width: 1.25rem;
			height: 0.5rem;
			stroke-width: 2;
		}
	}

	.chart-surface {
		position: relative;
		min-height: 12.5rem;
	}

	.chart-canvas,
	.chart-state {
		position: absolute;
		inset: 0;
	}

	.chart-state {
		display: grid;
		place-items: center;
		color: var(--c-text-extra-light);
		font: var(--f-ui-sm-roman);
		text-align: center;
	}

	.compare-link {
		justify-self: center;
		color: var(--c-link);
		font: var(--f-ui-sm-medium);
		text-align: center;
		text-decoration: underline;
		text-underline-offset: 0.2em;

		&:hover {
			text-decoration-thickness: 0.12em;
		}
	}

	@media (--viewport-sm-down) {
		.protocol-mini-chart {
			min-height: 15.5rem;
		}

		.chart-surface {
			min-height: 11.5rem;
		}
	}
</style>
