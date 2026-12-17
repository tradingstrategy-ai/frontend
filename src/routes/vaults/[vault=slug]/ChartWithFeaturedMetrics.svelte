<!--
@component
Displays the vault price chart alongside its featured performance metrics.

For non-USD vaults, hovering over the TVL metric reveals the equivalent
amounts in the denomination's native currency.
-->
<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import type { VaultInfo } from '$lib/top-vaults/schemas';
	import MetricsBox from '$lib/components/MetricsBox.svelte';
	import VaultPriceChart from '$lib/top-vaults/VaultPriceChart.svelte';
	import Profitability from '$lib/components/Profitability.svelte';
	import Tooltip from '$lib/components/Tooltip.svelte';
	import Metric from './Metric.svelte';
	import FeaturedPerformanceExample from './FeaturedPerformanceExample.svelte';
	import { formatDollar, formatNumber, formatPercent, formatTokenAmount } from '$lib/helpers/formatters';
	import type { TimeSpanKey } from '$lib/charts/time-span';
	import {
		getUnavailableNetReturnReason,
		getVaultCurrentTvlUsd,
		getVaultDenominationCurrency,
		getVaultPeakTvlUsd,
		getVaultTvlNative,
		hasNetVaultFeeInformation
	} from '$lib/top-vaults/helpers';
	import {
		getFeaturedPerformanceExample,
		getFeaturedPerformancePeriod,
		getFeaturedPerformanceReturnLabel,
		getFeaturedPerformanceReturnMode,
		type FeaturedPerformancePeriodKey
	} from './featured-performance';

	interface Props {
		vault: VaultInfo;
		chartLogoUrl?: string;
	}

	const EXAMPLE_CAPITAL_IN = 10_000;

	let { vault, chartLogoUrl }: Props = $props();
	let selectedReturnPeriod = $derived.by((): FeaturedPerformancePeriodKey => {
		const period = page.url.searchParams.get('period')?.toUpperCase();
		if (period === '1M' || period === '3M') return period;
		return period === 'MAX' ? 'Max' : '3M';
	});
	let featuredPerformance = $derived(getFeaturedPerformancePeriod(vault, selectedReturnPeriod));

	let unavailableNetReturnReason = $derived(getUnavailableNetReturnReason(vault));
	let hasNetFeeInformation = $derived(hasNetVaultFeeInformation(vault));
	let featuredPerformanceReturnMode = $derived(
		getFeaturedPerformanceReturnMode(hasNetFeeInformation, featuredPerformance.return.net.annualised)
	);
	let featuredPerformanceReturn = $derived(
		featuredPerformanceReturnMode === 'net'
			? featuredPerformance.return.net.annualised
			: featuredPerformance.return.gross.annualised
	);
	let featuredPerformanceReturnLabel = $derived(
		getFeaturedPerformanceReturnLabel(featuredPerformance.label, featuredPerformanceReturnMode)
	);
	let performanceExample = $derived(getFeaturedPerformanceExample(vault, featuredPerformance, EXAMPLE_CAPITAL_IN));
	let denominationCurrency = $derived(getVaultDenominationCurrency(vault));
	let showNativeTvl = $derived(denominationCurrency != null && denominationCurrency !== 'usd');
	let currentNativeTvl = $derived(getVaultTvlNative(vault, vault.current_nav));
	let peakNativeTvl = $derived(getVaultTvlNative(vault, vault.peak_nav));
	// Some international vault feeds provide a USD rate but no native-rate
	// conversion. Their denomination amount is still useful in the tooltip.
	let currentNativeTvlTooltip = $derived(currentNativeTvl ?? vault.current_nav);
	let peakNativeTvlTooltip = $derived(peakNativeTvl ?? vault.peak_nav);
	let nativeTvlTooltipCurrency = $derived(
		currentNativeTvl == null ? vault.denomination : denominationCurrency?.toUpperCase()
	);
	let showNativeTvlTooltip = $derived(showNativeTvl && currentNativeTvlTooltip != null);
	let nativeTvlLabel = $derived.by(() => {
		if (!showNativeTvl || currentNativeTvl == null || !denominationCurrency) return null;

		const peak = peakNativeTvl == null ? '' : ` / ${formatNativeTvlAmount(peakNativeTvl)}`;
		return `(${formatNativeTvlAmount(currentNativeTvl)}${peak}) ${denominationCurrency.toUpperCase()}`;
	});

	function formatNativeTvlAmount(value: number | null): string {
		return value == null ? '' : formatTokenAmount(value, 2);
	}

	function handleTimeSpanChange(timeSpan: TimeSpanKey): void {
		// Shallow routing updates browser history without updating page.url.
		selectedReturnPeriod = timeSpan === '1M' || timeSpan === '3M' ? timeSpan : 'Max';
		const url = new URL(window.location.href);
		url.searchParams.set('period', selectedReturnPeriod === 'Max' ? 'max' : selectedReturnPeriod);
		replaceState(url, page.state);
	}
</script>

<MetricsBox>
	<div class="chart-area">
		<VaultPriceChart
			{vault}
			{chartLogoUrl}
			initialTimeSpan={selectedReturnPeriod}
			onTimeSpanChange={handleTimeSpanChange}
		/>

		<div class="divider"></div>

		<div class="featured-metrics">
			<Metric size="xl" label={featuredPerformanceReturnLabel}>
				{#if featuredPerformanceReturnMode === 'net'}
					<span class="net-return-tooltip">
						<Tooltip>
							<span slot="trigger" class="net-return-tooltip-trigger">
								<Profitability of={featuredPerformanceReturn} />
							</span>
							<svelte:fragment slot="popup">
								<FeaturedPerformanceExample example={performanceExample} />
							</svelte:fragment>
						</Tooltip>
					</span>
				{:else}
					<Tooltip>
						<span slot="trigger" style:white-space="nowrap">
							<Profitability of={featuredPerformanceReturn} /><span class="gross-indicator">*</span>
						</span>
						<svelte:fragment slot="popup">
							{#if unavailableNetReturnReason}
								{unavailableNetReturnReason} The figure shows gross returns.
							{:else}
								Fee information for this protocol is not yet available. The calculation is based on gross profit and
								fees may apply.
							{/if}
						</svelte:fragment>
					</Tooltip>
				{/if}
			</Metric>
			<Metric size="xl" label="Total value locked">
				{#if showNativeTvlTooltip}
					<Tooltip>
						<svelte:fragment slot="trigger">
							<span class="tvl-tooltip-trigger underline">
								{formatDollar(getVaultCurrentTvlUsd(vault), 1)}
								<span class="sm">peak {formatDollar(getVaultPeakTvlUsd(vault), 1)}</span>
							</span>
						</svelte:fragment>
						<svelte:fragment slot="popup">
							<dl class="native-tvl-tooltip">
								<div>
									<dt>Current TVL ({nativeTvlTooltipCurrency})</dt>
									<dd>{formatNativeTvlAmount(currentNativeTvlTooltip)}</dd>
								</div>
								{#if peakNativeTvlTooltip != null}
									<div>
										<dt>Peak TVL ({nativeTvlTooltipCurrency})</dt>
										<dd>{formatNativeTvlAmount(peakNativeTvlTooltip)}</dd>
									</div>
								{/if}
							</dl>
						</svelte:fragment>
					</Tooltip>
				{:else}
					{formatDollar(getVaultCurrentTvlUsd(vault), 1)}
					<div class="sm">peak {formatDollar(getVaultPeakTvlUsd(vault), 1)}</div>
				{/if}
				{#if nativeTvlLabel}
					<div class="sm">{nativeTvlLabel}</div>
				{/if}
			</Metric>
			<div class="desktop">
				<Metric size="lg" label={`${featuredPerformance.label} Sharpe`}>
					{formatNumber(featuredPerformance.sharpe, 1)}
				</Metric>
				<Metric size="lg" label={`${featuredPerformance.label} volatility`}>
					{formatPercent(featuredPerformance.volatility, 1)}
				</Metric>
			</div>
		</div>
	</div>
</MetricsBox>

<style>
	.chart-area {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		gap: 1.75rem;
		min-width: 0;

		:global(.vault-price-chart) {
			min-width: 0;
		}

		.divider {
			width: 2px;
			background: var(--c-box-3);
		}

		.featured-metrics {
			display: grid;
			align-content: space-evenly;
			gap: var(--gap);
			padding-inline: 0.75rem;
			text-align: center;

			.gross-indicator {
				color: var(--c-text-light);
			}

			.net-return-tooltip-trigger {
				border-bottom: 1px dashed var(--c-text-light);
				white-space: nowrap;
			}

			.net-return-tooltip :global(.popup) {
				max-width: min(90vw, 28rem);
			}

			.tvl-tooltip-trigger {
				display: inline-grid;
				justify-items: center;
			}

			.native-tvl-tooltip {
				display: grid;
				gap: 0.35rem;
				margin: 0;

				div {
					display: flex;
					justify-content: space-between;
					gap: 1rem;
				}

				dt {
					color: var(--c-text-light);
				}

				dd {
					margin: 0;
					font-weight: 600;
				}
			}

			.sm {
				font: var(--f-ui-lg-medium);
				color: var(--c-text-extra-light);
			}
		}

		@media (--viewport-md-down) {
			grid-template-columns: minmax(0, 1fr);

			.divider {
				display: none;
			}

			.featured-metrics {
				grid-row: 1;
				display: flex;
				min-width: 0;
				justify-content: space-between;

				:global(.metric) {
					flex: 1 1 0;
					min-width: 0;
				}
			}
		}

		@media (--viewport-sm-down) {
			.featured-metrics {
				gap: 0.75rem;
				padding-inline: 0;

				:global(.metric.xl) {
					--value-font: var(--f-heading-lg-medium);
				}

				:global(.metric .label),
				:global(.metric .value) {
					overflow-wrap: anywhere;
				}
			}
		}
	}
</style>
