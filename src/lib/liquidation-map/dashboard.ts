import { z } from 'zod';

const series = z.record(z.string(), z.array(z.number().nullable()));
const cells = z.array(z.tuple([z.number(), z.number(), z.number()]));

/**
 * Combined market data of one coin in equal time steps. Every record is keyed by exchange and holds one
 * value per step, `null` where nothing was recorded.
 */
export const dashboardSchema = z.object({
	coin: z.string(),
	createdAt: z.number(),
	start: z.number(),
	stepMs: z.number().positive(),
	steps: z.number().int().positive(),
	/** `[open, close, low, high]` */
	candles: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable()),
	heat: z.object({
		low: z.number(),
		rowHeight: z.number().positive(),
		rows: z.number().int().positive(),
		/** `[step, row, thousands of USD]`; liquidation levels are known for Hyperliquid only */
		levels: cells,
		/** Resting orders of all markets in `orderMarkets` */
		orders: cells,
		orderMarkets: z.array(z.string())
	}),
	/** USD of closed positions */
	liquidations: z.object({ long: series, short: series }),
	/** USD bought minus sold at market */
	netBuying: series,
	/** USD, one side of each contract */
	openInterest: series,
	/** Percent per 8 hours */
	funding: series,
	/** Percent of accounts that are net long */
	longShare: series
});

export type Dashboard = z.infer<typeof dashboardSchema>;
export type Series = z.infer<typeof series>;

export const heatLayers = ['levels', 'orders', 'none'] as const;
export type HeatLayer = (typeof heatLayers)[number];

/** Pseudo-exchange that combines all others. */
export const ALL_EXCHANGES = 'all';

const names: Record<string, string> = {
	all: 'All exchanges',
	binance: 'Binance',
	bitget: 'Bitget',
	bybit: 'Bybit',
	coinbase: 'Coinbase',
	deribit: 'Deribit',
	gate: 'Gate',
	hyperliquid: 'Hyperliquid',
	lighter: 'Lighter',
	okx: 'OKX'
};

export const exchangeName = (id: string) => names[id] ?? id;

/** List every exchange that appears in at least one panel. */
export function getExchanges(data: Dashboard): string[] {
	const panels = [data.liquidations.long, data.netBuying, data.openInterest, data.funding, data.longShare];
	return [...new Set(panels.flatMap((panel) => Object.keys(panel)))].toSorted();
}

function pick(panel: Series, exchange: string): (number | null)[][] {
	return exchange === ALL_EXCHANGES ? Object.values(panel) : panel[exchange] ? [panel[exchange]] : [];
}

/**
 * Add exchanges up. A step counts only when every exchange has a value; a partial sum would look like a drop.
 * @param panel - Values per exchange
 * @param exchange - One exchange, or {@link ALL_EXCHANGES}
 * @param steps - Number of steps
 */
export function sumSeries(panel: Series, exchange: string, steps: number): (number | null)[] {
	const picked = pick(panel, exchange);
	return Array.from({ length: steps }, (_, step) => {
		if (!picked.length || picked.some((values) => values[step] == null)) return null;
		return picked.reduce((total, values) => total + (values[step] ?? 0), 0);
	});
}

/**
 * Average exchanges, optionally weighted, so a small exchange does not count as much as a large one.
 * @param panel - Values per exchange
 * @param exchange - One exchange, or {@link ALL_EXCHANGES}
 * @param steps - Number of steps
 * @param weights - Weight per exchange, such as open interest; exchanges without one are left out
 */
export function averageSeries(panel: Series, exchange: string, steps: number, weights?: Series): (number | null)[] {
	if (exchange !== ALL_EXCHANGES) return sumSeries(panel, exchange, steps);
	const entries = Object.entries(panel).filter(([name]) => !weights || weights[name]);
	return Array.from({ length: steps }, (_, step) => {
		let total = 0;
		let weightTotal = 0;
		for (const [name, values] of entries) {
			const value = values[step];
			const weight = weights ? weights[name][step] : 1;
			if (value == null || weight == null) return null;
			total += value * weight;
			weightTotal += weight;
		}
		return weightTotal > 0 ? total / weightTotal : null;
	});
}

/** Value above which heatmap colours stop getting stronger, so one huge level does not hide the rest. */
export function getHeatCeiling(values: Dashboard['heat']['levels']): number {
	if (!values.length) return 1;
	const sorted = values.map(([, , value]) => value).toSorted((left, right) => left - right);
	return Math.max(1, sorted[Math.floor((sorted.length - 1) * 0.985)]);
}
