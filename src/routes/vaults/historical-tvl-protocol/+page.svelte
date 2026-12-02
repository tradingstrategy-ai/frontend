<!--
Historical vault TVL by vault protocol page with a server-side aggregated weekly stacked line chart.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { JsonLd } from 'svelte-meta-tags';
	import MetaTags from '$lib/social-card/SocialCardMetaTags.svelte';
	import { loadHistoricalTvlChart } from '$lib/echarts/load-historical-tvl-chart.svelte';
	import Alert from '$lib/components/Alert.svelte';
	import HeroBanner from '$lib/components/HeroBanner.svelte';
	import Section from '$lib/components/Section.svelte';
	import type { HistoricalTvlByProtocolPayload } from '$lib/echarts/historical-tvl';
	import ScatterPlotSelector from '$lib/scatter-plot/ScatterPlotSelector.svelte';
	import TopVaultsOptIn from '$lib/top-vaults/TopVaultsOptIn.svelte';
	import VaultListingsSelector from '$lib/top-vaults/VaultListingsSelector.svelte';
	import HistoricalTvlProtocolChart from './HistoricalTvlProtocolChart.svelte';

	const title = 'Historical vault TVL by vault protocol';
	const description = 'Explore how stablecoin vault TVL has evolved across different vault protocols over time.';
	const chartDataVersion = 'usd-rates-v3';
	const chart = loadHistoricalTvlChart<HistoricalTvlByProtocolPayload>(
		resolve(`/vaults/historical-tvl-protocol/chart-data?v=${chartDataVersion}`)
	);
	let chartData = $derived(chart.data);
	let pageUrl = $derived(new URL(page.url.pathname, page.url.origin).href);
</script>

<MetaTags
	{title}
	{description}
	openGraph={{ siteName: 'Trading Strategy', url: pageUrl, title, description, type: 'website' }}
	twitter={{ site: '@TradingProtocol', cardType: 'summary', title, description }}
/>

<JsonLd
	schema={{
		'@context': 'http://schema.org',
		'@type': 'CollectionPage',
		name: title,
		description,
		url: pageUrl,
		provider: { '@type': 'Organization', name: 'Trading Strategy' },
		mainEntity: {
			'@type': 'ItemList',
			numberOfItems: chartData?.series.length ?? 0
		}
	}}
/>

<main class="historical-tvl-protocol-page">
	<div class="mobile-notice">
		<Alert size="sm" status="warning">This chart is best viewed on a large screen.</Alert>
	</div>

	<Section tag="header">
		<VaultListingsSelector />
		<HeroBanner>
			{#snippet subtitle()}
				Explore how <a href={resolve('/glossary/stablecoin')}>stablecoin</a>
				<a href={resolve('/glossary/vault')}>vault</a>
				<a href={resolve('/glossary/total-value-locked-tvl')}>TVL</a> has evolved across different
				<a href={resolve('/glossary/protocol')}>vault protocols</a> over time.
			{/snippet}
			{#snippet title()}
				<span>Historical vault TVL by vault protocol</span>
			{/snippet}
		</HeroBanner>
	</Section>

	<Section padding="sm" class="chart-section">
		<HistoricalTvlProtocolChart data={chartData} dataLoading={chart.loading} error={chart.error} />
		<ScatterPlotSelector />
	</Section>

	<Section>
		<TopVaultsOptIn />
	</Section>
</main>

<style>
	.historical-tvl-protocol-page {
		:global(.subtitle a) {
			text-decoration: underline;
		}
	}

	.mobile-notice {
		display: none;

		@media (max-width: 768px) {
			display: block;
			padding: 1rem var(--container-padding, 1rem);
		}
	}

	:global(.chart-section .standalone-historical-tvl-protocol-shell .chart-surface) {
		@media (--viewport-sm-down) {
			margin-inline: calc(-1 * var(--space-md));
			width: calc(100% + (2 * var(--space-md)));
		}
	}
</style>
