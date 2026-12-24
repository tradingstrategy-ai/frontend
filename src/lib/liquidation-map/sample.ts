import type { LiquidationFile, LiquidationMapCoin, TraderGroup, TriggerFile } from './schemas';

/** Invented prices and sizes. Nothing here comes from a market or a trader. */
export const sampleMarkets: Record<LiquidationMapCoin, { mark: number; step: number; size: number }> = {
	BTC: { mark: 50_000, step: 10, size: 900_000 },
	ETH: { mark: 2_000, step: 0.5, size: 500_000 },
	SOL: { mark: 100, step: 0.02, size: 90_000 }
};

/** Repeatable pseudo-random numbers (mulberry32), so the server, the tests and screenshots all agree. */
export function createRandom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
		return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
	};
}

/**
 * Simulate both source files for one coin, in the format the real source uses.
 * @param coin - Coin to simulate
 * @param group - Trader group; the profitable group is smaller
 */
export function createSampleFiles(coin: LiquidationMapCoin, group: TraderGroup) {
	const { mark, step, size } = sampleMarkets[coin];
	const random = createRandom(coin.charCodeAt(0) * 31 + (group === 'profitable' ? 7 : 0));
	const scale = group === 'profitable' ? 0.2 : 1;
	const createdAt = Date.UTC(2026, 0, 1, 12);
	const liquidations: LiquidationFile['bins'] = [];
	const triggers: TriggerFile['bins'] = [];

	for (let index = 0; index < 420; index++) {
		const distance = 0.004 + random() * 0.146;
		const isLong = random() < 0.58;
		const bin = Math.round((mark * (isLong ? 1 - distance : 1 + distance)) / step);
		// a few levels are far larger than the rest, as on real markets
		const value = Math.round(size * scale * (random() ** 6 * 12 + random() * 0.4) * (0.4 + distance * 6));
		liquidations.push(isLong ? [bin, 0, value, 0, 0] : [bin, 0, 0, 0, value]);
		if (index % 5 === 0) {
			const stopDistance = 0.003 + random() * 0.08;
			const stopBin = Math.round((mark * (isLong ? 1 - stopDistance : 1 + stopDistance)) / step);
			const stopValue = Math.round(size * scale * (random() ** 4 * 7 + 0.1));
			triggers.push(isLong ? [stopBin, stopValue, 0, 0, 0] : [stopBin, 0, stopValue, 0, 0]);
		}
	}

	return {
		liquidations: { mark, step, createdAt, bins: liquidations, ...(group === 'profitable' && { profitKnown: 0.95 }) },
		triggers: { mark, step, createdAt, coverage: 0.95, bins: triggers }
	} satisfies { liquidations: LiquidationFile; triggers: TriggerFile };
}
