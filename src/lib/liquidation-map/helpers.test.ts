import { describe, expect, test } from 'vitest';
import { formatLevelPrice, getLevelWidth, groupLevels, mergeLevels, sumLevels } from './helpers';
import { createSampleFiles } from './sample';
import { liquidationFileSchema, liquidationMapCoins, traderGroups, triggerFileSchema } from './schemas';

const createdAt = 0;

describe('mergeLevels', () => {
	const liquidations = {
		mark: 100,
		step: 0.5,
		createdAt,
		bins: [
			[190, 100, 900, 0, 0, 2, 0, 900, 0],
			[210, 0, 0, 200, 300],
			[10, 9999, 0, 0, 0]
		] as [number, number, number, number, number, ...number[]][]
	};
	const triggers = {
		mark: 100,
		step: 0.5,
		createdAt,
		coverage: 1,
		bins: [[190, 70, 0, 30, 0]] as [number, number, number, number, number][]
	};

	test('keeps liquidations and stops apart, and drops take-profits and far levels', () => {
		expect(mergeLevels(liquidations, triggers)).toEqual([
			{ price: 95, longLiquidations: 1000, shortLiquidations: 0, longStops: 70, shortStops: 0 },
			{ price: 105, longLiquidations: 0, shortLiquidations: 500, longStops: 0, shortStops: 0 }
		]);
	});
});

describe('groupLevels', () => {
	test.each(liquidationMapCoins)('loses no money for %s when regrouping', (coin) => {
		const { liquidations, triggers } = createSampleFiles(coin, 'everyone');
		const levels = mergeLevels(liquidations, triggers);
		for (const range of [0.05, 0.1, 0.15]) {
			const inRange = levels.filter((level) => Math.abs(level.price / liquidations.mark - 1) <= range + 1e-9);
			const { bars } = groupLevels(levels, liquidations.mark, range);
			expect(sumLevels(bars)).toEqual(sumLevels(inRange));
			expect(bars.length).toBeGreaterThan(25);
			expect(bars.length).toBeLessThan(65);
		}
	});

	test('puts a price on a boundary in the bar that starts there', () => {
		const level = { price: 0.3, longLiquidations: 5, shortLiquidations: 0, longStops: 0, shortStops: 0 };
		const { bars } = groupLevels([level], 0.3, 0.1);
		expect(bars.find((bar) => bar.longLiquidations > 0)?.price).toBe(0.3);
	});
});

test('getLevelWidth returns round widths', () => {
	expect(getLevelWidth(6000)).toBe(100);
	expect(getLevelWidth(9000)).toBe(200);
	expect(getLevelWidth(12)).toBeCloseTo(0.2);
});

test('formatLevelPrice shows the decimals the width needs', () => {
	expect(formatLevelPrice(45000, 200)).toBe('$45,000');
	expect(formatLevelPrice(57.2, 0.2)).toBe('$57.2');
	expect(formatLevelPrice(57.25, 0.25)).toBe('$57.3');
});

test('sample files match the format of the real source and are repeatable', () => {
	for (const coin of liquidationMapCoins) {
		for (const group of traderGroups) {
			const files = createSampleFiles(coin, group);
			expect(liquidationFileSchema.parse(files.liquidations)).toEqual(files.liquidations);
			expect(triggerFileSchema.parse(files.triggers)).toEqual(files.triggers);
			expect(createSampleFiles(coin, group)).toEqual(files);
		}
	}
});

test('rejects a file whose shorts would be liquidated below the market price', () => {
	const file = { mark: 100, step: 1, createdAt: 0 };
	expect(liquidationFileSchema.safeParse({ ...file, bins: [[90, 10, 500, 0, 0]] }).success).toBe(true);
	expect(liquidationFileSchema.safeParse({ ...file, bins: [[90, 10, 0, 0, 500]] }).success).toBe(false);
	expect(liquidationFileSchema.safeParse({ ...file, bins: [[110, 0, 500, 0, 0]] }).success).toBe(false);
});
