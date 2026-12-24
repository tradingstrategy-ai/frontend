<!--
Liquidation dashboard: price with liquidation levels, and activity combined across exchanges.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Alert from '$lib/components/Alert.svelte';
	import DataBox from '$lib/components/DataBox.svelte';
	import HeroBanner from '$lib/components/HeroBanner.svelte';
	import Section from '$lib/components/Section.svelte';
	import SegmentedControl from '$lib/components/SegmentedControl.svelte';
	import Timestamp from '$lib/components/Timestamp.svelte';
	import { formatUsd } from '$lib/echarts/cumulative-tvl-apy';
	import Spinner from '$lib/components/Spinner.svelte';
	import DashboardChart from '$lib/liquidation-map/DashboardChart.svelte';
	import {
		ALL_EXCHANGES,
		type Dashboard,
		type HeatLayer,
		exchangeName,
		getExchanges,
		heatLayers
	} from '$lib/liquidation-map/dashboard';
	import { formatLevelPrice, groupLevels, sumLevels } from '$lib/liquidation-map/helpers';
	import { type TraderGroup, liquidationMapCoins, traderGroups } from '$lib/liquidation-map/schemas';
	import MetaTags from '$lib/social-card/SocialCardMetaTags.svelte';

	const title = 'Crypto liquidation map';
	const description =
		'BTC, ETH and SOL price with liquidation levels, order books, executed liquidations, open interest and funding combined across exchanges.';

	const groupLabels: Record<TraderGroup, string> = { everyone: 'All traders', profitable: 'Profitable traders' };
	const layerLabels: Record<HeatLayer, string> = {
		levels: 'Liquidation levels',
		orders: 'Order books',
		none: 'Price only'
	};
	const tableRows = 10;

	let { data } = $props();
	let { map } = $derived(data);

	const range = 0.1;
	let layer = $state<HeatLayer>('levels');
	let exchange = $state(ALL_EXCHANGES);
	let dashboard = $state<Dashboard | null>(null);
	let loadError = $state(false);
	let exchanges = $derived(dashboard ? getExchanges(dashboard) : []);
	let markets = $derived(new Set(dashboard?.heat.orderMarkets.map((name) => name.split(':')[0].replace(/spot$/, ''))));

	$effect(() => {
		const { coin } = map;
		const controller = new AbortController();
		dashboard = null;
		loadError = false;
		fetch(`${resolve('/liquidation-map/chart-data')}?coin=${coin}`, { signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) throw new Error(`Chart data request failed with ${response.status}`);
				dashboard = await response.json();
			})
			.catch(() => {
				if (!controller.signal.aborted) loadError = true;
			});
		return () => controller.abort();
	});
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
				Price, liquidation levels and trading activity, combined across the largest exchanges.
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
			<SegmentedControl name="layer" options={heatLayers} bind:selected={layer} secondary>
				{#snippet children(option)}{layerLabels[option as HeatLayer]}{/snippet}
			</SegmentedControl>
			<label class="exchange">
				Exchange
				<select bind:value={exchange}>
					{#each [ALL_EXCHANGES, ...exchanges] as id (id)}
						<option value={id}>{exchangeName(id)}</option>
					{/each}
				</select>
			</label>
		</div>

		<div class="totals">
			<DataBox label="{map.coin} price" value={formatLevelPrice(map.mark, map.mark / 10_000)} size="sm" />
			<DataBox label="Longs liquidated, -10%" value={formatUsd(totals.longLiquidations)} size="sm" />
			<DataBox label="Shorts liquidated, +10%" value={formatUsd(totals.shortLiquidations)} size="sm" />
			<DataBox label="Stops closing longs, -10%" value={formatUsd(totals.longStops)} size="sm" />
			<DataBox label="Stops closing shorts, +10%" value={formatUsd(totals.shortStops)} size="sm" />
		</div>

		{#if dashboard}
			<DashboardChart data={dashboard} {map} {layer} {exchange} />
		{:else if loadError}
			<Alert size="sm" status="error" title="Chart unavailable">The chart data could not be loaded.</Alert>
		{:else}
			<div class="loading"><Spinner size="60" /></div>
		{/if}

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
			<h2>Largest liquidation levels on Hyperliquid</h2>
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
				<li>
					<strong>Liquidation levels and stops cover Hyperliquid only.</strong> It is the only large exchange that publishes
					traders' positions. They show what would close if the price got there.
				</li>
				<li>
					<strong>Everything else is combined across exchanges.</strong> Order books come from {[...markets]
						.map(exchangeName)
						.join(', ')}. Hover over a panel to see each exchange.
				</li>
				<li>Levels are a ceiling, not a forecast: traders often close or add margin before the price gets there.</li>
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

	.exchange {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		font: var(--f-ui-sm-medium);

		select {
			padding: 0.5rem 0.75rem;
			border: 1px solid var(--c-box-4);
			border-radius: var(--radius-md);
			color: inherit;
			background: var(--c-body);
			font: inherit;
		}
	}

	.loading {
		display: grid;
		place-items: center;
		min-height: 600px;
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
