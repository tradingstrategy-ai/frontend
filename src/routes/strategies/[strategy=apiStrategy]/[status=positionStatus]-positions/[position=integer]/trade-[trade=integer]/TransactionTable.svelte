<!--
@component
Table of the blockchain transactions behind a trade.

A multichain strategy trades on several chains, so each row shows and links to the chain of its own
transaction. `chain` is the strategy's chain, used for old transactions saved without a chain ID.

@example

```svelte
	<TransactionTable {chain} transactions={trade.blockchain_transactions} />
```
-->
<script lang="ts">
	import type { BlockchainTransaction } from 'trade-executor/schemas/blockchain-transaction';
	import { type Chain, getChain, getChainDisplayName } from '$lib/helpers/chain';
	import { writable } from 'svelte/store';
	import { createTable } from 'svelte-headless-table';
	import { createRender } from '$lib/components/datatable/utils';
	import DataTable from '$lib/components/datatable/DataTable.svelte';
	import BlockchainExplorerLink from './BlockchainExplorerLink.svelte';
	import TransactionStatus from './TransactionStatus.svelte';

	interface Props {
		chain: Chain;
		transactions?: BlockchainTransaction[];
	}

	let { chain, transactions = [] }: Props = $props();

	// svelte-ignore state_referenced_locally
	const transactionsStore = writable(transactions);

	// The page is reused when following a link between a repaired trade and its repair
	$effect(() => transactionsStore.set(transactions));

	const table = createTable(transactionsStore);

	const columns = table.createColumns([
		table.column({
			id: 'chain',
			header: 'Chain',
			accessor: ({ chain_id }) => getChainDisplayName(chain_id ?? chain.id)
		}),
		table.column({
			id: 'transaction_hash',
			header: 'Transaction hash',
			accessor: ({ tx_hash, chain_id }) => ({ tx_hash, chain: getChain(chain_id ?? chain.id) }),
			cell: ({ value }) => createRender(BlockchainExplorerLink, value)
		}),
		table.column({
			id: 'status',
			header: 'Status',
			accessor: ({ status, revert_reason }) => ({ status, revert_reason }),
			cell: ({ value }) => createRender(TransactionStatus, value)
		})
	]);

	const tableViewModel = table.createViewModel(columns);
</script>

<section class="transaction-table">
	<h2>Transactions</h2>
	<DataTable size="sm" {tableViewModel} />
</section>

<style>
	.transaction-table {
		overflow-x: auto;
		overflow-y: hidden;

		h2 {
			margin-bottom: var(--space-md);
			font: var(--f-heading-xl-medium);
			letter-spacing: var(--f-heading-xl-spacing, normal);

			@media (--viewport-sm-down) {
				font: var(--f-heading-md-medium);
				letter-spacing: var(--f-heading-md-spacing, normal);
			}
		}

		:global(.status) {
			text-align: right;
		}
	}
</style>
