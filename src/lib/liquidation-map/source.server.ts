import { env } from '$env/dynamic/private';
import { type Dashboard, dashboardSchema } from './dashboard';
import { createSampleDashboard } from './dashboard-sample';
import { mergeLevels } from './helpers';
import { createSampleFiles } from './sample';
import {
	type LiquidationMap,
	type LiquidationMapCoin,
	type TraderGroup,
	liquidationFileSchema,
	triggerFileSchema
} from './schemas';

/** The files are rebuilt about every 5 minutes; a slow source must not hold up the page. */
const TIMEOUT_MS = 5_000;

const getBaseUrl = () => env.TS_PRIVATE_LIQUIDATION_MAP_URL?.replace(/\/$/, '');

async function fetchFile(fetch: typeof globalThis.fetch, dataset: string, coin: LiquidationMapCoin): Promise<unknown> {
	const response = await fetch(`${getBaseUrl()}/${dataset}/latest/${coin}.json`, {
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`${dataset} request failed with ${response.status}`);
	return response.json();
}

/**
 * Load the price history and combined exchange data of one coin. Simulated only when no source is configured.
 * @param fetch - SvelteKit fetch
 * @param coin - Coin to load
 */
export async function fetchDashboard(fetch: typeof globalThis.fetch, coin: LiquidationMapCoin): Promise<Dashboard> {
	if (!getBaseUrl()) return createSampleDashboard(coin);
	return dashboardSchema.parse(await fetchFile(fetch, 'dashboard', coin));
}

/**
 * Load the latest liquidation and stop levels of one coin.
 *
 * Reads `<TS_PRIVATE_LIQUIDATION_MAP_URL>/<dataset>/latest/<COIN>.json`. Simulated data is used only when
 * that variable is unset. A failing source throws, so sample numbers can never pass for live ones.
 *
 * @param fetch - SvelteKit fetch
 * @param coin - Coin to load
 * @param group - Trader group to load
 */
export async function fetchLiquidationMap(
	fetch: typeof globalThis.fetch,
	coin: LiquidationMapCoin,
	group: TraderGroup
): Promise<LiquidationMap> {
	const suffix = group === 'profitable' ? '_profitable' : '';
	const baseUrl = getBaseUrl();

	const files = baseUrl
		? await Promise.all([
				fetchFile(fetch, `liquidation_map${suffix}`, coin),
				fetchFile(fetch, `trigger_map${suffix}`, coin)
			]).then(([liquidations, triggers]) => ({
				liquidations: liquidationFileSchema.parse(liquidations),
				triggers: triggerFileSchema.parse(triggers)
			}))
		: createSampleFiles(coin, group);

	return {
		coin,
		group,
		sample: !baseUrl,
		mark: files.liquidations.mark,
		createdAt: Math.min(files.liquidations.createdAt, files.triggers.createdAt),
		stopCoverage: files.triggers.coverage,
		profitCoverage: group === 'profitable' ? (files.liquidations.profitKnown ?? null) : null,
		levels: mergeLevels(files.liquidations, files.triggers)
	};
}
