/**
 * Fetch data needed to render the strategy frame and all subpages.
 */
import { browser } from '$app/environment';
import { error } from '@sveltejs/kit';
import type { ConnectedStrategyInfo } from 'trade-executor/models/strategy-info';
import { configuredStrategies } from 'trade-executor/schemas/configuration';
import { getStrategyInfo } from 'trade-executor/client/strategy-info';
import { getStrategyState } from 'trade-executor/client/state';
import { getChain } from '$lib/helpers/chain';
import { createVaultAdapter } from 'trade-executor/vaults/index.js';

export async function load({ params, fetch, parent }) {
	const strategyConf = configuredStrategies.get(params.strategy);
	if (!strategyConf) error(404, 'Not found');

	// SvelteKit copies a response read through its server-side `fetch` before rendering ends into the
	// HTML. The state file is up to 60 MB uncompressed, so the server uses the global `fetch` and the
	// browser downloads the executor's Brotli-compressed file itself. The browser retries once, because
	// pages that await the state change to an error without it. See docs/speed.md, "Strategy state file".
	const stateFetch = browser ? fetch : globalThis.fetch;
	const retryDelayMs = browser ? 1000 : undefined;

	// kick off slow `/state` request before awaiting metadata (returned as deferred promise)
	const state = getStrategyState(stateFetch, params.strategy, { retryDelayMs }).catch((e) => {
		console.error(`Error loading or parsing ${params.strategy} /state endpoint`);
		console.error(e);
	});

	let strategy: ConnectedStrategyInfo;

	try {
		strategy = await getStrategyInfo(fetch, strategyConf);
	} catch (e) {
		console.error(e);
		const stack = [
			`Error loading or parsing data from URL: ${strategyConf.url}/metadata`,
			e instanceof Error ? (e.stack ?? e.message) : String(e)
		];
		error(503, { message: 'Service Unavailable', stack });
	}

	// prevent non-admins from viewing private strategies
	const { admin } = await parent();
	if (!(admin || strategy.tags.includes('live'))) error(401, 'Unauthorized');

	const chain = getChain(strategy.on_chain_data.chain_id)!;

	const vault = createVaultAdapter(strategy.on_chain_data, strategy.fees);

	return {
		chain,
		strategy,
		vault,
		deferred: { state }
	};
}
