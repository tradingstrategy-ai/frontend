<!--
@component
Shows one-month vault return rankings or a zero-return message alongside linked strategy categories.
-->
<script lang="ts">
	import type { Chain } from '$lib/helpers/chain';
	import type { VaultCategoryLink } from '$lib/top-vaults/categories';
	import type { VaultInfo } from '$lib/top-vaults/schemas';
	import type { VaultProtocolMetadata } from '$lib/vault-protocol/schemas';
	import EntitySymbol from '$lib/components/EntitySymbol.svelte';
	import { resolve } from '$app/paths';
	import { getLogoUrl } from '$lib/helpers/assets';
	import { getVaultProtocolLogoUrl } from '$lib/vault-protocol/helpers.js';

	interface Props {
		vault: VaultInfo;
		chain: Chain | undefined;
		protocolMetadata: VaultProtocolMetadata | undefined;
		categories?: VaultCategoryLink[];
	}

	let { vault, chain, protocolMetadata, categories = [] }: Props = $props();
	const strategiesLabelId = $props.id();

	let period1m = $derived(vault.period_results.find((p) => p.period === '1M'));
	let hasRankings = $derived(
		period1m?.ranking_overall != null ||
			(period1m?.ranking_chain != null && chain != null) ||
			period1m?.ranking_protocol != null
	);
	let hasZeroMonthlyReturn = $derived(
		period1m?.error_reason === null && (period1m.cagr_net ?? period1m.cagr_gross) === 0
	);
	let showRank = $derived(hasRankings || hasZeroMonthlyReturn);
</script>

{#if showRank || categories.length > 0}
	<div class="vault-metadata" class:has-rankings={showRank}>
		{#if showRank}
			<div class="metadata-group rankings">
				<span class="metadata-label">Rank</span>
				{#if hasRankings}
					<ul>
						{#if period1m?.ranking_overall != null}
							<li>
								<span class="rank">#{period1m.ranking_overall}</span>
								<a href={resolve('/vaults')}>overall</a>
							</li>
						{/if}
						{#if period1m?.ranking_chain != null && chain}
							<li>
								<span class="rank">#{period1m.ranking_chain}</span>
								on
								<EntitySymbol size="0.875em" logoUrl={getLogoUrl('blockchain', chain.slug)}>
									<a href={resolve('/vaults/chains/[chain=slug]', { chain: chain.slug })}>
										{chain.name}
									</a>
								</EntitySymbol>
							</li>
						{/if}
						{#if period1m?.ranking_protocol != null}
							<li>
								<span class="rank">#{period1m.ranking_protocol}</span>
								on
								<EntitySymbol
									size="0.875em"
									logoUrl={protocolMetadata ? getVaultProtocolLogoUrl(protocolMetadata.slug) : undefined}
								>
									<a href={resolve(`/vaults/protocols/${vault.protocol_slug}`)}>
										{vault.protocol}
									</a>
								</EntitySymbol>
							</li>
						{/if}
					</ul>
				{:else}
					<p class="rank-status">Unranked (0% annualised return over one month)</p>
				{/if}
			</div>
		{/if}

		{#if categories.length > 0}
			<div class="metadata-group strategies">
				<span class="metadata-label" id={strategiesLabelId}>Strategies used by vault</span>
				<ul class="strategy-list" aria-labelledby={strategiesLabelId}>
					{#each categories as category (category.slug)}
						<li>
							<a href={resolve(`/vaults/strategies/${category.slug}`)}>{category.label}</a>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
{/if}

<style>
	.vault-metadata {
		--metadata-font: var(--f-ui-md-roman);
		--metadata-label-font: var(--f-ui-md-medium);

		display: grid;
		gap: var(--space-md);
		font: var(--metadata-font);

		@media (--viewport-lg-up) {
			grid-template-columns: auto minmax(0, 1fr);
			gap: var(--space-lg);

			&.has-rankings .strategies {
				padding-inline-start: var(--space-lg);
				border-inline-start: 1px solid var(--c-box-4);
			}
		}

		@media (--viewport-sm-down) {
			--metadata-font: var(--f-ui-sm-roman);
			--metadata-label-font: var(--f-ui-sm-medium);
		}

		.metadata-group {
			display: grid;
			align-content: start;
			gap: var(--space-xs);
			overflow-wrap: anywhere;
		}

		.metadata-label {
			color: var(--c-text-extra-light);
			font: var(--metadata-label-font);
		}

		.rank-status {
			margin: 0;
		}

		ul {
			display: flex;
			flex-wrap: wrap;
			gap: 0.5rem 1.25rem;
			list-style: none;
			margin: 0;
			padding: 0;
		}

		li {
			display: flex;
			align-items: center;
			gap: 0.5ex;
			color: var(--c-text-extra-light);
		}

		.rank,
		a {
			color: var(--c-text);
			font-weight: 600;
		}

		a {
			text-decoration: underline;
			text-underline-offset: 0.2em;

			&:hover {
				color: var(--c-text-light);
			}
		}

		.strategy-list {
			gap: 0;

			li {
				display: block;

				&:not(:last-child)::after {
					content: ',';
					margin-right: 0.3em;
				}
			}
		}
	}
</style>
