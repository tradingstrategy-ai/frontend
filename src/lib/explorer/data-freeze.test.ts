import { describe, expect, test } from 'vitest';
import { DEX_DATA_FREEZE_DATE, formatFreezeDate } from './data-freeze';

describe('DEX data freeze date', () => {
	test('is a valid ISO date', () => {
		expect(DEX_DATA_FREEZE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(Number.isNaN(new Date(DEX_DATA_FREEZE_DATE).valueOf())).toBe(false);
	});

	test('formats in UK style regardless of the server time zone', () => {
		expect(formatFreezeDate('2026-12-10')).toBe('10 December 2026');
		expect(formatFreezeDate('2027-01-01')).toBe('1 January 2027');
	});
});
