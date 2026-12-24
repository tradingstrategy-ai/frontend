import type { LiquidationFile, PriceLevel, TriggerFile } from './schemas';

/** Widest distance from the market price sent to the browser. */
export const MAX_RANGE = 0.15;

/** Bars per chart, few enough to stay readable on a phone. */
const TARGET_LEVELS = 60;

/** Pick a round price width that splits `span` into about {@link TARGET_LEVELS} bars. */
export function getLevelWidth(span: number): number {
	const raw = span / TARGET_LEVELS;
	const magnitude = 10 ** Math.floor(Math.log10(raw));
	const factor = [1, 2, 2.5, 5, 10].find((item) => item * magnitude >= raw) ?? 10;
	return factor * magnitude;
}

/**
 * Combine the two source files into levels within {@link MAX_RANGE} of the market price.
 * @param liquidations - Latest liquidation map
 * @param triggers - Latest stop and take-profit map
 */
export function mergeLevels(liquidations: LiquidationFile, triggers: TriggerFile): PriceLevel[] {
	const { mark } = liquidations;
	const levels = new Map<string, PriceLevel>();

	function levelAt(price: number): PriceLevel | undefined {
		if (Math.abs(price / mark - 1) > MAX_RANGE + 1e-9) return;
		const rounded = Number(price.toPrecision(10));
		const key = String(rounded);
		let level = levels.get(key);
		if (!level) {
			level = { price: rounded, longLiquidations: 0, shortLiquidations: 0, longStops: 0, shortStops: 0 };
			levels.set(key, level);
		}
		return level;
	}

	for (const [index, isolatedLong, crossLong, isolatedShort, crossShort] of liquidations.bins) {
		const level = levelAt(index * liquidations.step);
		if (!level) continue;
		level.longLiquidations += isolatedLong + crossLong;
		level.shortLiquidations += isolatedShort + crossShort;
	}
	for (const [index, long, short] of triggers.bins) {
		const level = levelAt(index * triggers.step);
		if (!level) continue;
		level.longStops += long;
		level.shortStops += short;
	}
	return [...levels.values()].sort((left, right) => left.price - right.price);
}

/**
 * Regroup levels into evenly spaced bars, including empty ones, so the price axis is linear.
 * @param levels - Levels sorted by price
 * @param mark - Market price
 * @param range - Distance from the market price to include, e.g. `0.1` for 10%
 */
export function groupLevels(levels: PriceLevel[], mark: number, range: number): { width: number; bars: PriceLevel[] } {
	const width = getLevelWidth(2 * range * mark);
	// the nudge keeps a price that sits exactly on a boundary in its own bar despite rounding
	const barIndex = (price: number) => Math.floor(price / width + 1e-6);
	const first = barIndex(mark * (1 - range));
	const last = barIndex(mark * (1 + range));
	const bars = Array.from(
		{ length: last - first + 1 },
		(_, index): PriceLevel => ({
			price: Number(((first + index) * width).toPrecision(10)),
			longLiquidations: 0,
			shortLiquidations: 0,
			longStops: 0,
			shortStops: 0
		})
	);
	for (const level of levels) {
		if (Math.abs(level.price / mark - 1) > range + 1e-9) continue;
		const bar = bars[barIndex(level.price) - first];
		if (!bar) continue;
		bar.longLiquidations += level.longLiquidations;
		bar.shortLiquidations += level.shortLiquidations;
		bar.longStops += level.longStops;
		bar.shortStops += level.shortStops;
	}
	return { width, bars };
}

/** Total each column over the given levels. */
export function sumLevels(levels: PriceLevel[]) {
	return levels.reduce(
		(total, level) => ({
			longLiquidations: total.longLiquidations + level.longLiquidations,
			shortLiquidations: total.shortLiquidations + level.shortLiquidations,
			longStops: total.longStops + level.longStops,
			shortStops: total.shortStops + level.shortStops
		}),
		{ longLiquidations: 0, shortLiquidations: 0, longStops: 0, shortStops: 0 }
	);
}

/**
 * Format a price with only as many decimals as the bar width needs.
 * @param price - Price in USD
 * @param width - Smallest price difference that must stay visible
 */
export function formatLevelPrice(price: number, width: number): string {
	const digits = Math.min(4, Math.max(0, Math.ceil(-Math.log10(width) - 1e-9)));
	return `$${price.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
