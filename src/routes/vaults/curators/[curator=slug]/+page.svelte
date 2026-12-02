<!--
Vault listing for a single curator — all vaults managed by the curator,
with an "about" panel and a TVL/return mini chart.
-->
<script lang="ts">
	import { page } from '$app/state';
	import TopVaultsPage from '$lib/top-vaults/TopVaultsPage.svelte';
	import TopVaultsTable from '$lib/top-vaults/TopVaultsTable.svelte';
	import { getCuratorCryptoFamily } from '$lib/top-vaults/listing/definitions';
	import { JsonLd } from 'svelte-meta-tags';
	import MetaTags from '$lib/social-card/SocialCardMetaTags.svelte';
	import VaultGroupMiniChart from '../../VaultGroupMiniChart.svelte';
	import { formatDollar, formatPercent } from '$lib/helpers/formatters';
	import { getCuratorSocialLogoUrl, getMetadataSocialCardImageUrl } from '$lib/social-card/helpers';
	import { getItemListElements, getHubTitleParts } from '$lib/top-vaults/hub-seo';

	let { data } = $props();
	let { curatorSlug, curatorName, curator, initialTopVaults } = $derived(data);

	/** Google truncates search snippets around this length; keep the meta description within it */
	const META_DESCRIPTION_MAX_LENGTH = 160;

	/** Ensure a plain-text fragment reads as a full sentence when concatenated */
	function asSentence(text: string) {
		const trimmed = text.trim();
		return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
	}

	/** Clip text at a word boundary (with an ellipsis) so it fits within maxLength */
	function clipAtWord(text: string, maxLength: number) {
		if (text.length <= maxLength) return text;
		const clipped = text.slice(0, maxLength - 1);
		const lastSpace = clipped.lastIndexOf(' ');
		return `${clipped.slice(0, lastSpace > 0 ? lastSpace : maxLength - 1).replace(/[,;:.]$/, '')}…`;
	}

	// search wording: "<curator> vaults" (see .claude/plans/seo-round-4-vault-rankings.md)
	let heading = $derived(`${curatorName} vaults`);
	let titleParts = $derived(getHubTitleParts(heading, ['APY, TVL and risk', 'APY and TVL']));
	let fullDescription = $derived.by(() => {
		// same figures as the listing the page shows (default filters applied)
		const { matchingCount: listedCount, totalTvl: listedTvl, avgTvlWeightedApy1M: listedApy } = data.listingSummary;
		const stats =
			listedCount > 0
				? `${curatorName} has ${listedCount} listed stablecoin ${listedCount === 1 ? 'vault' : 'vaults'} with ${formatDollar(listedTvl, 1)} TVL${
						listedApy == null ? '' : ` and a ${formatPercent(listedApy, 1)} average APY over the last 30 days`
					}. The curator may have more vaults outside supported blockchains and vault protocols.`
				: `Vaults curated by ${curatorName}, with their APY and TVL.`;
		const about = curator.short_description ? ` ${asSentence(curator.short_description)}` : '';
		return `${stats}${about}`;
	});
	// Clip the listing summary for the search snippet.
	let metaDescription = $derived(clipAtWord(fullDescription, META_DESCRIPTION_MAX_LENGTH));
	let socialDescription = $derived(curator.short_description?.trim() || fullDescription);
	let pageUrl = $derived(new URL(page.url.pathname, page.url.origin).href);
	let logoUrl = $derived(getCuratorSocialLogoUrl(curator));
	let socialImageUrl = $derived(getMetadataSocialCardImageUrl('curator', curator));
	let socialProfileUrls = $derived([curator.twitter, curator.linkedin].filter((url) => url != null));
</script>

<MetaTags
	{titleParts}
	description={metaDescription}
	image={socialImageUrl}
	imageAlt={socialImageUrl ? `${curatorName} logo` : undefined}
	openGraph={{
		siteName: 'Trading Strategy',
		url: pageUrl,
		title: heading,
		description: socialDescription,
		type: 'website'
	}}
	twitter={{
		site: '@TradingProtocol',
		title: heading,
		description: socialDescription
	}}
/>

<JsonLd
	schema={{
		'@context': 'http://schema.org',
		'@type': 'CollectionPage',
		dateModified: initialTopVaults.generated_at,
		name: heading,
		description: fullDescription,
		url: pageUrl,
		provider: { '@type': 'Organization', name: 'Trading Strategy' },
		image: logoUrl ?? undefined,
		about: {
			'@type': 'Organization',
			name: curatorName,
			url: curator.website ?? undefined,
			logo: logoUrl ?? undefined,
			sameAs: socialProfileUrls.length > 0 ? socialProfileUrls : undefined
		},
		mainEntity: {
			'@type': 'ItemList',
			numberOfItems: data.listingSummary.matchingCount,
			itemListElement: getItemListElements(initialTopVaults.vaults, page.url.origin)
		}
	}}
/>

<TopVaultsPage
	topVaults={initialTopVaults}
	totalVaultCount={data.totalVaultCount}
	initialHasMore={data.initialHasMore}
	listingKey={data.listingKey}
	listingScope={data.listingScope}
	listingSummary={data.listingSummary}
	curatorMetadata={curator}
	title={heading}
	showFilters
	defaultTvlKey="any"
	defaultHideUnknown={0}
	defaultSort="tvl"
>
	{#snippet detailAside()}
		<VaultGroupMiniChart
			title="{curatorName}: TVL and returns across stablecoin vaults"
			dataUrl="/vaults/curators/{curatorSlug}/chart-data.bin"
			compareLabel="Compare all curators"
			compareHref="/vaults/curators"
			emptyDataSubject="Curator data"
		/>
	{/snippet}
	{#snippet beforeTable()}
		{#if data.cryptoListings.length}
			<h2>Stablecoin vaults</h2>
		{/if}
	{/snippet}
	{#snippet afterTable()}
		{#each data.cryptoListings as listing (listing.listingKey)}
			{@const family = getCuratorCryptoFamily(listing.listingKey)}
			<section class="crypto-vaults" aria-labelledby="{family}-vaults">
				<h2 id="{family}-vaults">{family?.toUpperCase()}-denominated vaults</h2>
				<TopVaultsTable
					topVaults={listing.initialTopVaults}
					totalVaultCount={listing.totalVaultCount}
					initialHasMore={listing.initialHasMore}
					listingKey={listing.listingKey}
					listingScope={listing.listingScope}
					listingSummary={listing.listingSummary}
					showFilters
					defaultTvlKey="any"
					defaultHideUnknown={0}
					defaultSort="tvl"
					showStablecoinOnlyMeta={false}
					allowVaultComparison={false}
				/>
			</section>
		{/each}
	{/snippet}
</TopVaultsPage>

<style>
	h2 {
		margin: 0;
		font: var(--f-heading-md-medium);
	}

	.crypto-vaults {
		display: grid;
		min-width: 0;
		gap: var(--space-md);
		margin-top: var(--space-lg);
	}
</style>
