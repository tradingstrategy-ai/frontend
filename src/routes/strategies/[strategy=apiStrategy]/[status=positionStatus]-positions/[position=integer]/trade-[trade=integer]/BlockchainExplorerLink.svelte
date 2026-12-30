<!--
@component
Transaction hash linked to its chain's block explorer. Shows a dash when the transaction was never
broadcast and so has no hash.

@example

```svelte
	<BlockchainExplorerLink chain={getChain(tx.chain_id)} tx_hash={tx.tx_hash} />
```
-->
<script lang="ts">
	import { type Chain, getExplorerUrl } from '$lib/helpers/chain';

	interface Props {
		chain: Maybe<Chain>;
		tx_hash: Maybe<Address>;
	}
	let { chain, tx_hash }: Props = $props();
</script>

{#if tx_hash}
	<a target="_blank" rel="external noreferrer" href={getExplorerUrl(chain, tx_hash)}>
		{tx_hash}
	</a>
{:else}
	-
{/if}

<style>
	a {
		font: inherit;

		&:hover {
			text-decoration: underline;
		}
	}
</style>
