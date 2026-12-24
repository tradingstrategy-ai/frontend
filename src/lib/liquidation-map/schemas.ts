import { z } from 'zod';

/** Coins with a stop and take-profit map as well as a liquidation map. */
export const liquidationMapCoins = ['BTC', 'ETH', 'SOL'] as const;
export type LiquidationMapCoin = (typeof liquidationMapCoins)[number];

/** Whose positions are counted: every known trader, or those with an all-time profit. */
export const traderGroups = ['everyone', 'profitable'] as const;
export type TraderGroup = (typeof traderGroups)[number];

const usd = z.number().nonnegative();

/** The price can move a little between reading the positions and the price itself. */
const MAX_WRONG_SIDE_SHARE = 0.05;

/**
 * Latest liquidation map of one coin. A bin is
 * `[price / step, isolated longs, cross longs, isolated shorts, cross shorts, …]` in USD; the remaining
 * columns are not used on the page.
 *
 * Longs can only be liquidated below the market price and shorts above it. A file that mostly breaks this
 * has another column order, and is rejected rather than drawn.
 */
export const liquidationFileSchema = z
	.object({
		mark: z.number().positive(),
		step: z.number().positive(),
		createdAt: z.number(),
		profitKnown: z.number().optional(),
		bins: z.array(z.tuple([z.number(), usd, usd, usd, usd]).rest(z.number()))
	})
	.refine(({ mark, step, bins }) => {
		let total = 0;
		let wrongSide = 0;
		for (const [index, isolatedLong, crossLong, isolatedShort, crossShort] of bins) {
			const isBelow = index * step < mark;
			total += isolatedLong + crossLong + isolatedShort + crossShort;
			wrongSide += isBelow ? isolatedShort + crossShort : isolatedLong + crossLong;
		}
		return wrongSide <= total * MAX_WRONG_SIDE_SHARE;
	}, 'liquidations are on the wrong side of the market price');

/**
 * Latest stop and take-profit map of one coin. A bin is
 * `[price / step, long stops, short stops, long take-profits, short take-profits]` in USD.
 */
export const triggerFileSchema = z.object({
	mark: z.number().positive(),
	step: z.number().positive(),
	createdAt: z.number(),
	coverage: z.number(),
	bins: z.array(z.tuple([z.number(), usd, usd, usd, usd]))
});

export type LiquidationFile = z.infer<typeof liquidationFileSchema>;
export type TriggerFile = z.infer<typeof triggerFileSchema>;

/** One price level. Liquidations and stops stay separate: a position can have both, so a sum would count it twice. */
export interface PriceLevel {
	price: number;
	longLiquidations: number;
	shortLiquidations: number;
	longStops: number;
	shortStops: number;
}

export interface LiquidationMap {
	coin: LiquidationMapCoin;
	group: TraderGroup;
	/** Simulated numbers, shown when no data source is configured. */
	sample: boolean;
	mark: number;
	/** Older of the two source files, epoch milliseconds. */
	createdAt: number;
	/** Share of position dollars whose stops were read recently, 0–1. */
	stopCoverage: number;
	/** Share of position dollars whose owner's profit is known, 0–1; only for the profitable group. */
	profitCoverage: number | null;
	levels: PriceLevel[];
}
