import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { blockchainTransactionSchema } from 'trade-executor/schemas/blockchain-transaction';
import { getChain } from '$lib/helpers/chain';
import TransactionTable from './TransactionTable.svelte';

// DataTable measures itself with ResizeObserver, which jsdom does not provide
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
);

const arbitrum = getChain(42161)!;
const tx_hash = `0x${'a'.repeat(64)}`;

function createTransaction(overrides: Record<string, unknown>) {
	return blockchainTransactionSchema.parse({
		type: 'lagoon_vault',
		nonce: 1,
		asset_deltas: [],
		other: {},
		status: true,
		tx_hash,
		...overrides
	});
}

function renderTransaction(overrides: Record<string, unknown>) {
	return render(TransactionTable, { chain: arbitrum, transactions: [createTransaction(overrides)] });
}

describe('TransactionTable', () => {
	test.each([
		[1, 'Ethereum', 'https://etherscan.io'],
		[999, 'HyperEVM', 'https://hyperevmscan.io'],
		[null, 'Arbitrum One', 'https://arbiscan.io'],
		[123456789, 'Chain 123456789', 'https://blockscan.com']
	])('shows chain %s as %s and links to its explorer', (chain_id, name, explorer) => {
		renderTransaction({ chain_id });
		expect(screen.getByText(name)).toBeInTheDocument();
		expect(screen.getByRole('link')).toHaveAttribute('href', `${explorer}/tx/${tx_hash}`);
	});

	test('shows the new transactions when the trade changes', async () => {
		const { rerender } = renderTransaction({ chain_id: 1 });
		const nextHash = `0x${'b'.repeat(64)}`;
		await rerender({ transactions: [createTransaction({ chain_id: 999, tx_hash: nextHash })] });
		expect(screen.getByRole('link')).toHaveAttribute('href', `https://hyperevmscan.io/tx/${nextHash}`);
		expect(screen.queryByText('Ethereum')).not.toBeInTheDocument();
	});

	test('shows no link for a transaction without a hash', () => {
		renderTransaction({ chain_id: 1, tx_hash: null });
		expect(screen.queryByRole('link')).not.toBeInTheDocument();
	});
});
