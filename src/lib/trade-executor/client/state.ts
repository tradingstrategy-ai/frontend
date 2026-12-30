import { error, isHttpError } from '@sveltejs/kit';
import { publicApiError } from '$lib/helpers/public-api';
import { configuredStrategies } from '../schemas/configuration';
import { stateSchema } from '../schemas/state';

export async function getRawStrategyState(fetch: Fetch, strategyId: string) {
	const strategy = configuredStrategies.get(strategyId);
	if (!strategy) error(404, 'Not found');

	const url = `${strategy.url}/state`;
	let resp;
	try {
		resp = await fetch(url);
	} catch (e) {
		const stack = [`Error loading data from URL: ${url}`, (e as Error).message];
		error(503, { message: 'Service Unavailable', stack });
	}

	if (!resp.ok) {
		throw await publicApiError(resp);
	}

	return resp.json();
}

/**
 * Load and validate the state file of a strategy.
 *
 * @param fetch the fetch function to use; SvelteKit's server-side `fetch` embeds the file in the HTML
 * @param strategyId ID of a configured strategy
 * @param options.retryDelayMs when set, retry once after this wait if the request fails, the executor
 *   answers with a 5xx status or the body is not valid JSON, as after a download that was cut off.
 *   A 4xx answer or a state that fails validation is not retried.
 */
export async function getStrategyState(fetch: Fetch, strategyId: string, options: { retryDelayMs?: number } = {}) {
	const { retryDelayMs } = options;

	const rawPayload = await getRawStrategyState(fetch, strategyId).catch(async (e) => {
		if (retryDelayMs === undefined || (isHttpError(e) && e.status < 500)) throw e;
		await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
		return getRawStrategyState(fetch, strategyId);
	});

	return stateSchema.parse(rawPayload);
}
