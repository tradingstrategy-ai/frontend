<!--
@component
Render the vault share-price chart with TVL bars and benchmark overlays.

Perpetual futures and crypto-exposed GMX pools show BTC/ETH benchmarks. GMX GM BTC and ETH
pools show their respective market asset only, while stable-stable GM swap pools use the U.S.
Treasury benchmark. Perpetual futures vaults also include an underwater
drawdown pane (equity curve tearsheet style); remaining vaults show a US 3M T-bill instead.
The tooltip includes current and maximum drawdown up to the hovered date in the selected range.

Benchmark lines are rebased to the vault share price for the selected range
so relative performance is comparable on a single axis.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { VaultInfo } from './schemas';
	import usTreasuryLogo from '$lib/assets/logos/tokens/us-treasury.svg';
	import { BaselineSeries as BaselineSeriesType, HistogramSeries } from 'lightweight-charts';
	import ChartContainer from '$lib/charts/ChartContainer.svelte';
	import AreaSeries from '$lib/charts/AreaSeries.svelte';
	import CoinbaseBenchmarkSeries from './CoinbaseBenchmarkSeries.svelte';
	import TreasuryBenchmarkSeries from './TreasuryBenchmarkSeries.svelte';
	import Series from '$lib/charts/Series.svelte';
	import SeriesLabel from '$lib/charts/SeriesLabel.svelte';
	import ChartTooltip from '$lib/charts/ChartTooltip.svelte';
	import Tooltip from '$lib/components/Tooltip.svelte';
	import { removeOnError } from '$lib/actions/image';
	import { getLogoUrl } from '$lib/helpers/assets';
	import { isPerpetualFuturesVault } from './isPerpetualFuturesVault';
	import { getVaultAssetType } from './helpers';
	import { getVaultPriceBenchmarkTokens } from './vault-price-benchmarks';
	import { computeDrawdownSeries, computeMaxDrawdownSeries } from './drawdown';
	import type { PriceScaleCalculator, SimpleDataItem } from '$lib/charts/types';
	import {
		formatDollar,
		formatInterestRate,
		formatPercent,
		formatTokenAmount,
		notFilledMarker
	} from '$lib/helpers/formatters';
	import { annualizedReturn } from '$lib/helpers/financial';
	import { formatDate, resampleTimeSeries } from '$lib/charts/helpers';
	import type { TimeSpanKey } from '$lib/charts/time-span';
	const TRAILING_RETURN_DAYS = 30;
	const TRAILING_RETURN_SECONDS = TRAILING_RETURN_DAYS * 86_400;

	/** Let lightweight-charts auto-scale to the vault share price only (benchmarks excluded via priceScaleCalculator={() => null}) */
	const vaultPriceScaleCalculator: PriceScaleCalculator = (data) => {
		if (!data.length) return null;
		const values = data.map((d) => (d as { value: number }).value).filter((v) => v != null);
		if (!values.length) return null;
		const min = Math.min(...values);
		const max = Math.max(...values);
		return { priceRange: { minValue: min, maxValue: max } };
	};

	interface Props {
		vault: VaultInfo;
		/** Optional logo URL for the vault legend item, preferring curator over protocol logos. */
		chartLogoUrl?: string;
		/** Range selected when the chart is opened or the URL changes. */
		initialTimeSpan?: TimeSpanKey;
		/** Called when the chart range selector changes. */
		onTimeSpanChange?: (timeSpan: TimeSpanKey) => void;
	}

	let { vault, chartLogoUrl, initialTimeSpan = '3M', onTimeSpanChange }: Props = $props();

	let benchmarkTokens = $derived(getVaultPriceBenchmarkTokens(vault));
	let showCryptoBenchmarks = $derived(benchmarkTokens.length > 0);
	let showDrawdown = $derived(isPerpetualFuturesVault(vault));
	let assetType = $derived(getVaultAssetType(vault));
	let isSharePriceEquivalent = $derived(vault.features.includes('share_price_equivalence'));
	let chartTitle = $derived(isSharePriceEquivalent ? 'Equity curve' : 'Share token price');

	let loading = $state(true);
	let chartError = $state<string>();
	let priceData = $state<[number, number][]>();
	let tvlData = $state<[number, number][]>();

	type ChartSeriesKind = 'vault-price' | 'drawdown' | 'tvl';
	type ChartSeriesPoint = {
		value: number;
		customValues?: { annualizedReturn?: number; series?: ChartSeriesKind; period?: string; maxDrawdown?: number };
	};

	function withChartSeriesKind(data: SimpleDataItem[], series: ChartSeriesKind) {
		let lookbackIndex = 0;

		return data.map((item, index) => {
			const lookbackTime = item.time - TRAILING_RETURN_SECONDS;
			while (lookbackIndex < index - 1 && data[lookbackIndex + 1].time <= lookbackTime) {
				lookbackIndex++;
			}

			const lookbackPoint =
				series === 'vault-price' && data[lookbackIndex]?.time <= lookbackTime ? data[lookbackIndex] : undefined;
			const returnRate = lookbackPoint && lookbackPoint.value > 0 ? item.value / lookbackPoint.value - 1 : undefined;
			const itemDate = item.time * 1000;
			const lookbackDate = lookbackPoint ? lookbackPoint.time * 1000 : undefined;
			const annualized =
				series === 'vault-price' && returnRate != null && lookbackDate != null && itemDate > lookbackDate
					? annualizedReturn(lookbackDate, itemDate, returnRate)
					: undefined;

			return { ...item, customValues: { ...item.customValues, annualizedReturn: annualized, series } };
		});
	}

	function getBenchmarkCustomValues(point: unknown) {
		if (!point || typeof point !== 'object' || !('customValues' in point)) return undefined;
		return (point as { customValues?: { symbol?: string; percentChange?: number; usdPrice?: number } }).customValues;
	}

	function getCryptoBenchmarkCustomValues(points: unknown[], symbol: string) {
		return points.map(getBenchmarkCustomValues).find((values) => values?.symbol === symbol);
	}

	function getTreasuryCustomValues(point: unknown) {
		if (!point || typeof point !== 'object' || !('customValues' in point)) return undefined;
		const customValues = (
			point as { customValues?: { percentChange?: number; annualRate?: number; rateDate?: number } }
		).customValues;
		return customValues?.annualRate != null || customValues?.rateDate != null ? customValues : undefined;
	}

	function getSeriesValuePoint(points: unknown[], series: ChartSeriesKind) {
		return points.find((point) => {
			if (!point || typeof point !== 'object' || !('value' in point)) return false;
			const item = point as { value?: unknown; customValues?: { series?: unknown } };
			return typeof item.value === 'number' && item.customValues?.series === series;
		}) as ChartSeriesPoint | undefined;
	}

	async function fetchMetrics(vaultId: string) {
		loading = true;
		chartError = undefined;
		priceData = undefined;
		tvlData = undefined;
		try {
			let resp = await fetch(`/vaults/${vaultId}/metrics.bin`);
			// The endpoint answers 503 after 15 s while a cold query carries on and fills its
			// cache, so one retry usually succeeds
			if (resp.status === 503) {
				await new Promise((resolve) => setTimeout(resolve, 3_000));
				resp = await fetch(`/vaults/${vaultId}/metrics.bin`);
			}
			if (!resp.ok) throw new Error(`Vault metrics request failed: ${resp.status}`);
			const data = await resp.json();
			priceData = data.price.filter(
				([timestamp, price]: [number, number | null]) =>
					Number.isFinite(timestamp) && typeof price === 'number' && Number.isFinite(price)
			);
			tvlData = data.tvl;
			if (!priceData?.length) {
				chartError = vault.stablecoinish
					? `Stablecoin exchange rate missing for ${vault.denomination} stablecoin`
					: 'Share token price data unavailable';
			}
		} catch {
			chartError = 'Unable to load share token price data';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		fetchMetrics(vault.id);
	});

	const formatValue = (v: number) => formatTokenAmount(v, 2);

	let vaultDirection = $state(0);

	function getVaultColor(direction: number) {
		if (direction < 0) return 'var(--c-bearish)';
		if (direction > 0) return 'var(--c-bullish)';
		return 'var(--c-text-ultra-light)';
	}

	type LegendItem = {
		label: string;
		color: string;
		logoUrl?: string;
		href?: '/glossary/risk-free-rate';
		tooltip?: string;
	};

	const benchmarkLegend: LegendItem[] = $derived(
		showCryptoBenchmarks
			? [
					{ label: vault.name, color: getVaultColor(vaultDirection), logoUrl: chartLogoUrl },
					...benchmarkTokens.map((token) => ({
						label: token,
						color: token === 'BTC' ? '#f7931a80' : '#627eea80',
						logoUrl: getLogoUrl('token', token.toLowerCase())
					}))
				]
			: [
					{ label: vault.name, color: getVaultColor(vaultDirection), logoUrl: chartLogoUrl },
					{
						label: 'US 3M T-bill',
						color: '#4a90d9a0',
						logoUrl: usTreasuryLogo,
						href: '/glossary/risk-free-rate',
						tooltip: '3-month US Treasury market-yield benchmark.'
					}
				]
	);
</script>

<div class={['vault-price-chart', showDrawdown && 'has-drawdown']}>
	<ChartContainer
		timeSpanOptions={['1M', '3M', 'Max']}
		{initialTimeSpan}
		{onTimeSpanChange}
		{loading}
		error={chartError}
		data={priceData}
		{formatValue}
		options={{
			handleScroll: false,
			handleScale: false,
			...(showDrawdown && {
				localization: { priceFormatter: (v: number) => (v >= -1 && v < 0 ? formatPercent(v, 1) : formatValue(v)) }
			})
		}}
	>
		{#snippet title()}
			<h2 class="chart-title">
				<Tooltip>
					<span slot="trigger" class="underline">{chartTitle}</span>
					<svelte:fragment slot="popup">
						{#if isSharePriceEquivalent}
							The approximation value of one US Dollar deposited
						{:else}
							Share token represents a single fungible unit of this {assetType}, which depositors receive in exchange
							for their money. This chart tracks the onchain reported value of a single share token, which reflects the
							{assetType}'s performance. Different smart contracts have different methods to report share token price,
							and sometimes the information may be incorrect.
						{/if}
					</svelte:fragment>
				</Tooltip>
			</h2>
		{/snippet}

		{#snippet series({ data, timeSpan, range })}
			{@const vaultSeriesData = withChartSeriesKind(data, 'vault-price')}
			{@const tvlSeriesData = withChartSeriesKind(resampleTimeSeries(tvlData ?? [], timeSpan.interval), 'tvl')}

			<AreaSeries
				data={vaultSeriesData}
				options={{ priceLineVisible: false, crosshairMarkerVisible: false }}
				priceScaleOptions={{ scaleMargins: { top: 0.1, bottom: 0.1 } }}
				priceScaleCalculator={vaultPriceScaleCalculator}
				onVisibleDataChange={(_, profitInfo) => (vaultDirection = profitInfo.direction)}
			/>

			{#if data.length > 1 && range}
				{#if showCryptoBenchmarks}
					{#each benchmarkTokens as token (token)}
						<CoinbaseBenchmarkSeries
							productId={`${token}-USD` as 'BTC-USD' | 'ETH-USD'}
							{data}
							timeBucket={timeSpan.timeBucket}
							{range}
							color={token === 'BTC' ? '#f7931a80' : '#627eea80'}
						/>
					{/each}

					{#if showDrawdown}
						{@const ddPeriod = !timeSpan.spanDays ? 'All-time' : timeSpan.spanDays <= 30 ? '1M' : '3M'}
						{@const rangeStart = range ? Math.floor(range[0].getTime() / 1000) : 0}
						{@const windowData = range ? data.filter((d) => d.time >= rangeStart) : data}
						{@const drawdownSeriesData = (() => {
							const drawdowns = computeDrawdownSeries(windowData.map(({ time, value }) => [time, value]));
							const maxDrawdowns = computeMaxDrawdownSeries(drawdowns);
							return drawdowns.map(([, value], index) => ({
								time: windowData[index].time,
								value,
								customValues: {
									series: 'drawdown' as const,
									period: ddPeriod,
									maxDrawdown: maxDrawdowns[index][1]
								}
							}));
						})()}
						<Series
							type={BaselineSeriesType}
							data={drawdownSeriesData}
							options={{
								baseValue: { type: 'price', price: 0 },
								priceLineVisible: false,
								crosshairMarkerVisible: false,
								lineWidth: 1
							}}
							paneIndex={1}
							priceScaleOptions={{ scaleMargins: { top: 0.12, bottom: 0.16 } }}
							callback={({ series }) => {
								series.getPane().setHeight(120);
								series.applyOptions({
									topLineColor: 'transparent',
									topFillColor1: 'transparent',
									topFillColor2: 'transparent',
									bottomLineColor: '#c0392b',
									bottomFillColor1: 'rgba(192, 57, 43, 0.25)',
									bottomFillColor2: 'rgba(192, 57, 43, 0.25)'
								});
							}}
						>
							<SeriesLabel heading>Drawdown</SeriesLabel>
						</Series>
					{/if}
				{:else}
					<TreasuryBenchmarkSeries {data} timeBucket={timeSpan.timeBucket} {range} color="#4a90d9a0" />
				{/if}

				<Series
					type={HistogramSeries}
					data={tvlSeriesData}
					options={{ priceLineVisible: false, color: 'transparent' }}
					paneIndex={showDrawdown ? 2 : 1}
					priceScaleOptions={{ scaleMargins: { top: 0.25, bottom: 0 } }}
					callback={({ series, colors }) => {
						series.getPane().setHeight(150);
						series.applyOptions({ color: colors.box3 });
					}}
				>
					<SeriesLabel heading>TVL</SeriesLabel>
				</Series>
			{/if}
		{/snippet}

		{#snippet tooltip({ point, time }, seriesData, timeSpan)}
			{#if showCryptoBenchmarks}
				{@const price = getSeriesValuePoint(seriesData, 'vault-price')}
				{@const btc = getCryptoBenchmarkCustomValues(seriesData, 'BTC')}
				{@const eth = getCryptoBenchmarkCustomValues(seriesData, 'ETH')}
				{@const drawdown = getSeriesValuePoint(seriesData, 'drawdown')}
				{@const tvl = getSeriesValuePoint(seriesData, 'tvl')}
				{#if price || btc || eth || tvl}
					<ChartTooltip {point}>
						<div class="tooltip-date">{formatDate(time as number, timeSpan.timeBucket)}</div>
						<dl class="tooltip-items">
							<dt>1M ann return:</dt>
							<dd>{formatPercent(price?.customValues?.annualizedReturn, 1, 1, { signDisplay: 'exceptZero' })}</dd>
							<dt>Price:</dt>
							<dd>{price ? formatValue(price.value) : notFilledMarker} {vault.denomination}</dd>
							{#if benchmarkTokens.includes('BTC')}
								<dt>BTC:</dt>
								<dd>
									{formatPercent(btc?.percentChange, 1, 1, { signDisplay: 'exceptZero' })}
									{#if btc?.usdPrice}<span class="benchmark-usd">{formatDollar(btc.usdPrice, 1)}</span>{/if}
								</dd>
							{/if}
							{#if benchmarkTokens.includes('ETH')}
								<dt>ETH:</dt>
								<dd>
									{formatPercent(eth?.percentChange, 1, 1, { signDisplay: 'exceptZero' })}
									{#if eth?.usdPrice}<span class="benchmark-usd">{formatDollar(eth.usdPrice, 1)}</span>{/if}
								</dd>
							{/if}
							{#if showDrawdown}
								<dt>Drawdown {drawdown?.customValues?.period ?? ''}:</dt>
								<dd>{formatPercent(drawdown?.value, 2, 2)}</dd>
								<dt>Max drawdown:</dt>
								<dd>{formatPercent(drawdown?.customValues?.maxDrawdown, 2, 2)}</dd>
							{/if}
							<dt>TVL:</dt>
							<dd>{tvl ? formatValue(tvl.value) : notFilledMarker}</dd>
						</dl>
					</ChartTooltip>
				{/if}
			{:else}
				{@const treasury = seriesData.map(getTreasuryCustomValues).find(Boolean)}
				{@const price = getSeriesValuePoint(seriesData, 'vault-price')}
				{@const tvl = getSeriesValuePoint(seriesData, 'tvl')}
				{#if price || treasury || tvl}
					<ChartTooltip {point}>
						<div class="tooltip-date">{formatDate(time as number, timeSpan.timeBucket)}</div>
						<dl class="tooltip-items">
							<dt>1M ann return:</dt>
							<dd>{formatPercent(price?.customValues?.annualizedReturn, 1, 1, { signDisplay: 'exceptZero' })}</dd>
							<dt>Price:</dt>
							<dd>{price ? formatValue(price.value) : notFilledMarker} {vault.denomination}</dd>
							<dt>TVL:</dt>
							<dd>{tvl ? formatValue(tvl.value) : notFilledMarker}</dd>
						</dl>
						{#if treasury}
							<dl class="tooltip-items tooltip-items-secondary">
								<dt>T-bill ann return:</dt>
								<dd>{formatInterestRate(treasury.annualRate)}</dd>
								{#if treasury.rateDate != null}
									<dt>Rate date:</dt>
									<dd>{formatDate(treasury.rateDate, '1d')}</dd>
								{/if}
								<dt>T-bill earned:</dt>
								<dd>{formatPercent(treasury.percentChange, 1, 1, { signDisplay: 'exceptZero' })}</dd>
							</dl>
						{/if}
					</ChartTooltip>
				{/if}
			{/if}
		{/snippet}

		{#snippet footer()}
			<footer class="benchmark-legend" aria-label="Chart legend">
				{#each benchmarkLegend as benchmark (benchmark.label)}
					{#if benchmark.tooltip}
						<Tooltip>
							<a
								slot="trigger"
								class="legend-item"
								style:--legend-color={benchmark.color}
								href={resolve(benchmark.href ?? '/')}
							>
								<span class="legend-swatch" aria-hidden="true"></span>
								{#if benchmark.logoUrl}
									<img class="legend-logo" src={benchmark.logoUrl} alt="" aria-hidden="true" use:removeOnError />
								{/if}
								<span>{benchmark.label}</span>
							</a>
							<svelte:fragment slot="popup">
								<p>{benchmark.tooltip}</p>
								<p>
									<a href={resolve(benchmark.href ?? '/')}>Click here for more information</a>
								</p>
							</svelte:fragment>
						</Tooltip>
					{:else}
						<div class="legend-item" style:--legend-color={benchmark.color}>
							<span class="legend-swatch" aria-hidden="true"></span>
							{#if benchmark.logoUrl}
								<img class="legend-logo" src={benchmark.logoUrl} alt="" aria-hidden="true" use:removeOnError />
							{/if}
							<span>{benchmark.label}</span>
						</div>
					{/if}
				{/each}
			</footer>
		{/snippet}
	</ChartContainer>
</div>

<style>
	.vault-price-chart {
		margin-bottom: -0.25rem;

		.chart-title {
			font: var(--f-heading-md-medium);
			letter-spacing: var(--f-heading-md-spacing, normal);

			@media (--viewport-sm-down) {
				font: var(--f-ui-sm-roman);
				letter-spacing: 0.1em;
				text-transform: uppercase;

				:global(.underline) {
					border-bottom: 0;
				}
			}
		}

		:global([data-css-props]) {
			--chart-aspect-ratio: auto;
			--chart-height: 26rem;
		}

		&.has-drawdown :global([data-css-props]) {
			--chart-height: 34rem;
		}

		.tooltip-date {
			margin-bottom: 0.75rem;
			font: var(--f-ui-sm-bold);
			letter-spacing: var(--ls-ui-sm, normal);
			color: var(--c-text-extra-light);
		}

		.tooltip-items {
			display: grid;
			grid-template-columns: auto auto;
			align-items: end;
			gap: 0.25rem 0.75rem;

			dt {
				font: var(--f-ui-sm-medium);
				letter-spacing: var(--ls-ui-sm, normal);
				color: var(--c-text-extra-light);
				text-transform: uppercase;
			}

			dd {
				font: var(--f-ui-md-medium);
				letter-spacing: var(--ls-ui-md, normal);
				color: var(--c-text);
			}

			.benchmark-usd {
				margin-left: 0.25rem;
				font: var(--f-ui-sm-roman);
				letter-spacing: var(--ls-ui-sm, normal);
				color: var(--c-text-extra-light);
			}

			&.tooltip-items-secondary {
				margin-top: 0.75rem;
				padding-top: 0.75rem;
				border-top: 1px solid var(--c-box-3);

				dt,
				dd {
					font-size: 80%;
				}
			}
		}

		.benchmark-legend {
			margin-top: 0.75rem;
			margin-bottom: -0.25rem;
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 0.75rem 1rem;
			justify-content: center;

			:global(.tooltip) {
				display: inline-flex;
				align-items: center;
			}

			:global(.tooltip .trigger) {
				display: inline-flex;
				align-items: center;
			}
		}

		.legend-item {
			display: inline-flex;
			align-items: center;
			gap: 0.5rem;
			font: var(--f-ui-sm-medium);
			letter-spacing: var(--ls-ui-sm, normal);
			color: var(--c-text-extra-light);
			text-decoration: none;
		}

		.legend-logo {
			width: 1.25rem;
			height: 1.25rem;
			flex: 0 0 auto;
			object-fit: contain;
		}

		.legend-swatch {
			width: 1.5rem;
			height: 0;
			border-top: 2px solid var(--legend-color);
			border-radius: 999px;
		}
	}
</style>
