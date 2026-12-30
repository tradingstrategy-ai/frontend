import { describe, expect, test } from 'vitest';
import { multichainAddress, tradingPairKind } from './identifier';

describe('multichainAddress', () => {
	test.each([
		'0xa1b6d8efbcb2fb750a84dbc05649fa4968034f04',
		'0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
		'lighter-pool-281474976552443',
		'vlt:2zqosukicgltfcjdet4kpmecvfg'
	])('accepts %s', (address) => {
		expect(multichainAddress.parse(address)).toBe(address);
	});

	test.each(['', 'not-an-address', '0x', 'lighter-pool-', 'lighter-pool-abc'])('rejects "%s"', (address) => {
		expect(multichainAddress.safeParse(address).success).toBe(false);
	});
});

test('tradingPairKind accepts CCTP bridges and still rejects unknown kinds', () => {
	expect(tradingPairKind.parse('cctp_bridge')).toBe('cctp_bridge');
	expect(tradingPairKind.safeParse('new_kind').success).toBe(false);
});
