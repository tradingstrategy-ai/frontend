<!--
Hyperliquid liquidation map: where open positions would be liquidated, and where stops would close them.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Alert from '$lib/components/Alert.svelte';
	import DataBox from '$lib/components/DataBox.svelte';
	import HeroBanner from '$lib/components/HeroBanner.svelte';
	import Section from '$lib/components/Section.svelte';
	import SegmentedControl from '$lib/components/SegmentedControl.svelte';
	import Timestamp from '$lib/components/Timestamp.svelte';
	import { formatUsd } from '$lib/echarts/cumulative-tvl-apy';
	import LiquidationMapChart from '$lib/liquidation-map/LiquidationMapChart.svelte';
	import { formatLevelPrice, groupLevels, sumLevels } from '$lib/liquidation-map/helpers';
	import { type TraderGroup, liquidationMapCoins, traderGroups } from '$lib/liquidation-map/schemas';
	import MetaTags from '$lib/social-card/SocialCardMetaTags.svelte';

	const title = 'Hyperliquid liquidation map';
	const description =
		'See the prices where open Hyperliquid positions in BTC, ETH and SOL would be liquidated, and where stop orders would close them.';

	const groupLabels: Record<TraderGroup, string> = { everyone: 'All traders', profitable: 'Profitable traders' };
	const ranges = ['5%', '10%', '15%'];
	const tableRows = 10;

	let { data } = $props();
	let { map } = $derived(data);

	let rangeLabel = $state('10%');
	let range = $derived(Number.parseInt(rangeLabel) / 100);
	let grouped = $derived(groupLevels(map.levels, map.mark, range));
	let totals = $derived(sumLevels(grouped.bars));
	let largest = $derived(
		grouped.bars
			.map((bar) => ({ ...bar, liquidations: bar.longLiquidations + bar.shortLiquidations }))
			.filter((bar) => bar.liquidations > 0)
			.toSorted((left, right) => right.liquidations - left.liquidations)
			.slice(0, tableRows)
	);

	function select(name: string, value: string) {
		const url = new URL(page.url);
		url.searchParams.set(name, value);
		goto(url, { replaceState: true, noScroll: true, keepFocus: true });
	}

	const percent = (value: number) => `${Math.floor(value * 100)}%`;
</script>

<MetaTags {title} {description} />

<main class="liquidation-map-page">
	<Section tag="header">
		<HeroBanner {title}>
			{#snippet subtitle()}
				Where open positions would be liquidated, and where stop orders would close them.
			{/snippet}
		</HeroBanner>
	</Section>

	<Section padding="sm" gap="xs">
		{#if map.sample}
			<Alert size="sm" status="warning" title="Preview with simulated data">
				Every price and amount on this page is invented to show the design.
			</Alert>
		{/if}

		<div class="controls">
			<SegmentedControl
				name="coin"
				options={liquidationMapCoins}
				selected={map.coin}
				secondary
				onchange={({ value }) => select('coin', value)}
			/>
			<SegmentedControl
				name="traders"
				options={traderGroups}
				selected={map.group}
				secondary
				onchange={({ value }) => select('traders', value)}
			>
				{#snippet children(option)}{groupLabels[option as TraderGroup]}{/snippet}
			</SegmentedControl>
			<SegmentedControl name="range" options={ranges} bind:selected={rangeLabel} secondary>
				{#snippet children(option)}±{option}{/snippet}
			</SegmentedControl>
		</div>

		<div class="totals">
			<DataBox label="{map.coin} price" value={formatLevelPrice(map.mark, map.mark / 10_000)} size="sm" />
			<DataBox label="Longs liquidated below" value={formatUsd(totals.longLiquidations)} size="sm" />
			<DataBox label="Shorts liquidated above" value={formatUsd(totals.shortLiquidations)} size="sm" />
			<DataBox label="Stops closing longs" value={formatUsd(totals.longStops)} size="sm" />
			<DataBox label="Stops closing shorts" value={formatUsd(totals.shortStops)} size="sm" />
		</div>

		<LiquidationMapChart {map} {range} />

		<p class="freshness">
			{#if !map.sample}
				Updated <Timestamp date={map.createdAt} relative />.
			{/if}
			Stops cover {percent(map.stopCoverage)} of known position value.
			{#if map.profitCoverage !== null}
				Trader profit is known for {percent(map.profitCoverage)} of position value; the rest is left out.
			{/if}
		</p>

		<div class="table-wrapper">
			<h2>Largest liquidation levels</h2>
			<table>
				<thead>
					<tr>
						<th>Price range</th>
						<th>From price</th>
						<th>Longs liquidated</th>
						<th>Shorts liquidated</th>
					</tr>
				</thead>
				<tbody>
					{#each largest as bar (bar.price)}
						<tr>
							<td>
								{formatLevelPrice(bar.price, grouped.width)} to {formatLevelPrice(
									bar.price + grouped.width,
									grouped.width
								)}
							</td>
							<td>{(((bar.price + grouped.width / 2) / map.mark - 1) * 100).toFixed(1)}%</td>
							<td>{bar.longLiquidations ? formatUsd(bar.longLiquidations) : '—'}</td>
							<td>{bar.shortLiquidations ? formatUsd(bar.shortLiquidations) : '—'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<div class="notes">
			<h2>How to read this</h2>
			<ul>
				<li>Each bar is the value of open positions that would be liquidated if the price reached that level.</li>
				<li>This is a ceiling, not a forecast: traders often close or add margin before the price gets there.</li>
				<li>Liquidations and stops overlap, so do not add them together. A stop usually closes a position first.</li>
				<li>Positions under $10,000 are not included.</li>
			</ul>
		</div>
	</Section>
</main>

<style>
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 2rem;
	}

	.totals {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
		gap: 0.75rem;
	}

	.freshness {
		margin: 0;
		color: var(--c-text-light);
		font: var(--f-ui-sm-roman);
	}

	h2 {
		margin: 0 0 1rem;
		font: var(--f-heading-sm-medium);
	}

	.table-wrapper {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font: var(--f-ui-md-roman);

		:is(th, td) {
			padding: 0.625rem 0.75rem;
			border-bottom: 1px solid var(--c-box-3);
			text-align: right;
			white-space: nowrap;

			&:first-child {
				text-align: left;
			}
		}
	}

	.notes ul {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding-left: 1.25rem;
		font: var(--f-ui-md-roman);
	}
</style>
