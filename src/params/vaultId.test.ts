import { describe, test, expect } from 'vitest';
import { match } from './vaultId';

describe('vaultId param matcher', () => {
	test('matches EVM hex address', () => {
		expect(match('1-0xabc123def456')).toBe(true);
	});

	test('matches GRVT vlt: format', () => {
		expect(match('325-vlt:38t5xhy')).toBe(true);
	});

	test('matches Lighter pool format', () => {
		expect(match('9998-lighter-pool-281474976625478')).toBe(true);
	});

	test('matches Lighter Robinhood pool format', () => {
		expect(match('9998-lighter-pool-robinhood-281474976710654')).toBe(true);
	});

	test('matches Hibachi vault format', () => {
		expect(match('9997-hibachi-vault-2')).toBe(true);
	});

	test('matches ApeX vault format', () => {
		expect(match('9995-apex-vault-1856279848381710336')).toBe(true);
	});

	test('matches native Derive V3 vaults on their dataset chain only', () => {
		expect(match('9993-derive-v3-vault-117554')).toBe(true);
		expect(match('957-derive-v3-vault-117554')).toBe(false);
		expect(match('9993-derive-v3-vault-invalid')).toBe(false);
	});

	test('rejects bare address without chain ID', () => {
		expect(match('0xabc123')).toBe(false);
	});

	test('rejects unknown format', () => {
		expect(match('9997-unknown-format')).toBe(false);
	});
});

describe('Solana vault routes', () => {
	test('accepts complete dataset keys only on Solana', () => {
		expect(match(`9992-solana-vault-${'ab'.repeat(32)}`)).toBe(true);
		expect(match(`1-solana-vault-${'ab'.repeat(32)}`)).toBe(false);
		expect(match(`9992-solana-vault-${'a'.repeat(63)}`)).toBe(false);
		expect(match(`9992-solana-vault-${'g'.repeat(64)}`)).toBe(false);
		expect(match(`9992-0x${'ab'.repeat(20)}`)).toBe(false);
		expect(match('9992-lighter-pool-123')).toBe(false);
	});
});
