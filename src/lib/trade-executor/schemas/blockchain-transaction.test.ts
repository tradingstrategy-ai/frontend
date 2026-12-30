import { describe, expect, test } from 'vitest';
import { blockchainTransactionSchema } from './blockchain-transaction';

const hash = 'ca9f7c2311492a4b2fc294e876a1c80458e0e39d777cac8a1599ccd66855b0c7';

function parseHash(tx_hash?: unknown) {
	return blockchainTransactionSchema.safeParse({ type: 'hot_wallet', nonce: 1, asset_deltas: [], other: {}, tx_hash });
}

describe('blockchainTransactionSchema tx_hash', () => {
	test('adds a missing 0x prefix and keeps an existing one', () => {
		expect(parseHash(hash).data?.tx_hash).toBe(`0x${hash}`);
		expect(parseHash(`0x${hash}`).data?.tx_hash).toBe(`0x${hash}`);
	});

	test('allows a transaction that has no hash yet', () => {
		expect(parseHash(null).success).toBe(true);
		expect(parseHash(undefined).success).toBe(true);
	});

	test('rejects a value that is not a transaction hash', () => {
		expect(parseHash('deadbeef').success).toBe(false);
		expect(parseHash('0xrequest').success).toBe(false);
		expect(parseHash('pending').success).toBe(false);
	});
});
