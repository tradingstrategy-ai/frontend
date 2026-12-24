import { error, json } from '@sveltejs/kit';
import { liquidationMapCoins } from '$lib/liquidation-map/schemas';
import { fetchDashboard } from '$lib/liquidation-map/source.server';

/** Price history and combined exchange data; separate from the page because it is several hundred kilobytes. */
export async function GET({ fetch, url }) {
	const coin = liquidationMapCoins.find((item) => item === url.searchParams.get('coin'));
	if (!coin) error(400, 'Unknown coin');
	try {
		return json(await fetchDashboard(fetch, coin), { headers: { 'cache-control': 'public, max-age=60' } });
	} catch (cause) {
		console.error('Liquidation dashboard unavailable:', cause instanceof Error ? cause.message : 'unknown error');
		error(503, 'Chart data is temporarily unavailable');
	}
}
