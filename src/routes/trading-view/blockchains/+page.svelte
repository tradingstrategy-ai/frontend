<!--
	Display chain information and indexing status
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import MetaTags from '$lib/social-card/SocialCardMetaTags.svelte';
	import Breadcrumbs from '$lib/breadcrumb/Breadcrumbs.svelte';
	import Button from '$lib/components/Button.svelte';
	import HeroBanner from '$lib/components/HeroBanner.svelte';
	import Section from '$lib/components/Section.svelte';
	import { canonicalChains } from '$lib/helpers/chain';
	import { getLogoUrl } from '$lib/helpers/assets';
</script>

<MetaTags
	titleParts={['Blockchains', 'DEX trading data']}
	description="Explore decentralised exchange trading pairs, tokens and exchanges across every blockchain Trading Strategy tracks."
/>

<Breadcrumbs labels={{ blockchains: 'Blockchains' }} />

<main class="blockchains-page">
	<Section>
		<HeroBanner title="Blockchains" subtitle="List of currently active blockchains producing trading data." />
	</Section>

	<Section>
		<div class="chains">
			{#each canonicalChains as chain (chain.slug)}
				<a class="tile b" href={resolve('/trading-view/[chain=slug]', { chain: chain.slug })}>
					<div class="tile c">
						<img alt={`${chain.name} logo`} src={getLogoUrl('blockchain', chain.slug)} />
					</div>
					<h3>{chain.name}</h3>
					<Button>View details</Button>
				</a>
			{/each}
		</div>
	</Section>
</main>

<style>
	.chains {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(22rem, 1fr));
		gap: 1.5rem;
		margin-top: 1rem;

		a {
			display: grid;
			padding: 1.5rem;
			gap: 1rem;
			justify-items: center;
			--button-width: clamp(10rem, 50%, 15rem);
		}

		div {
			height: 5rem;
			width: 5rem;
			border-radius: 50%;
			margin-bottom: 0.5rem;
			padding: 1rem;
		}

		h3 {
			font: var(--f-heading-md-medium);
		}
	}
</style>
