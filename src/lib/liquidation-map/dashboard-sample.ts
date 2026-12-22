import type { Dashboard } from './dashboard';
import { createRandom, sampleMarkets } from './sample';
import type { LiquidationMapCoin } from './schemas';

const STEP_MS = 15 * 60_000;
const STEPS = 288;
const ROWS = 90;

/**
 * Simulate a combined dashboard whose last price equals the sample market price.
 * @param coin - Coin to simulate
 */
export function createSampleDashboard(coin: LiquidationMapCoin): Dashboard {
	const { mark, size } = sampleMarkets[coin];
	const random = createRandom(coin.charCodeAt(1) * 97);
	const noise = () => random() + random() + random() - 1.5;
	const round = (value: number) => Number(value.toPrecision(7));

	// walk backwards from the sample price, so the chart ends exactly there
	const closes = [mark];
	for (let step = 1; step <= STEPS; step++) {
		const drift = Math.sin(step / 31) * 0.0006;
		closes.unshift(closes[0] * (1 + noise() * 0.0028 + drift));
	}
	const candles = Array.from({ length: STEPS }, (_, step): [number, number, number, number] => {
		const [open, close] = [closes[step], closes[step + 1]];
		const wick = () => random() * 0.0016;
		const low = Math.min(open, close) * (1 - wick());
		const high = Math.max(open, close) * (1 + wick());
		return [round(open), round(close), round(low), round(high)];
	});

	const low = Math.min(...candles.map(([, , value]) => value)) * 0.94;
	const high = Math.max(...candles.map(([, , , value]) => value)) * 1.06;
	const rowHeight = (high - low) / ROWS;

	const levels: Dashboard['heat']['levels'] = [];
	const orders: Dashboard['heat']['orders'] = [];
	for (let cluster = 0; cluster < 240; cluster++) {
		const row = Math.floor(random() * ROWS);
		const price = low + (row + 0.5) * rowHeight;
		const from = Math.floor(random() * STEPS * 0.8);
		const value = (size / 1000) * (random() ** 5 * 22 + 0.4);
		const side = Math.sign(candles[from][1] - price);
		for (let step = from; step < STEPS; step++) {
			// a level is gone once the price has reached it
			if (side > 0 ? candles[step][2] <= price : candles[step][3] >= price) break;
			levels.push([step, row, Math.round(value * (0.85 + random() * 0.3))]);
		}
	}
	const walls = Array.from({ length: ROWS }, () => 0.15 + random() ** 7 * 5);
	for (let step = 0; step < STEPS; step++) {
		for (let row = 0; row < ROWS; row++) {
			const distance = Math.abs(low + (row + 0.5) * rowHeight - candles[step][1]) / mark;
			orders.push([
				step,
				row,
				Math.round((size / 250) * walls[row] * Math.exp(-distance * 14) * (0.8 + random() * 0.4))
			]);
		}
	}

	const moves = candles.map(([open, close]) => close / open - 1);
	const perExchange = (shares: Record<string, number>, value: (step: number, share: number) => number) =>
		Object.fromEntries(
			Object.entries(shares).map(([name, share]) => [name, moves.map((_, step) => round(value(step, share)))])
		);
	const volume = { binance: 0.55, bybit: 0.2, hyperliquid: 0.1, okx: 0.15 };
	const liquidated = { ...volume, lighter: 0.02 };
	const closing = (direction: 1 | -1) =>
		perExchange(liquidated, (step, share) => {
			const move = Math.max(0, moves[step] * direction);
			return size * share * (move * 700) ** 2 * (0.5 + random());
		});
	const walk = (start: number, wobble: number) => {
		let value = start;
		return () => (value += noise() * wobble + (start - value) * 0.03);
	};
	const walks = (shares: Record<string, number>, start: (share: number) => number, wobble: (share: number) => number) =>
		Object.fromEntries(
			Object.entries(shares).map(([name, share]) => {
				const next = walk(start(share), wobble(share));
				return [name, moves.map(() => round(next()))];
			})
		);

	return {
		coin,
		createdAt: Date.UTC(2026, 0, 1, 12),
		start: Date.UTC(2026, 0, 1, 12) - STEPS * STEP_MS,
		stepMs: STEP_MS,
		steps: STEPS,
		candles,
		heat: { low, rowHeight, rows: ROWS, levels, orders, orderMarkets: ['binance', 'bybit', 'hyperliquid', 'okx'] },
		liquidations: { long: closing(-1), short: closing(1) },
		netBuying: perExchange(volume, (step, share) => size * 60 * share * (moves[step] * 260 + noise() * 0.5)),
		openInterest: walks(
			volume,
			(share) => size * 9000 * share,
			(share) => size * 60 * share
		),
		funding: walks(
			volume,
			() => 0.006,
			() => 0.0012
		),
		longShare: walks(
			{ binance: 1, bybit: 1, gate: 1, okx: 1 },
			() => 64,
			() => 0.7
		)
	};
}
