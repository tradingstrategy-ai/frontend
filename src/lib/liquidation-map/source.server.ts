import { env } from '$env/dynamic/private';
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
	const baseUrl = env.TS_PRIVATE_LIQUIDATION_MAP_URL?.replace(/\/$/, '');
	const suffix = group === 'profitable' ? '_profitable' : '';

	async function fetchFile(dataset: string): Promise<unknown> {
		const response = await fetch(`${baseUrl}/${dataset}${suffix}/latest/${coin}.json`, {
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		if (!response.ok) throw new Error(`${dataset} request failed with ${response.status}`);
		return response.json();
	}

	const files = baseUrl
		? await Promise.all([fetchFile('liquidation_map'), fetchFile('trigger_map')]).then(([liquidations, triggers]) => ({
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
