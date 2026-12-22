import { error } from '@sveltejs/kit';
import { liquidationMapCoins, traderGroups } from '$lib/liquidation-map/schemas';
import { fetchLiquidationMap } from '$lib/liquidation-map/source.server';

export async function load({ fetch, url, setHeaders }) {
	const coin = liquidationMapCoins.find((item) => item === url.searchParams.get('coin')) ?? 'BTC';
	const group = traderGroups.find((item) => item === url.searchParams.get('traders')) ?? 'everyone';

	try {
		const map = await fetchLiquidationMap(fetch, coin, group);
		setHeaders({ 'cache-control': 'public, max-age=60' });
		// a preview: reachable by link only, and kept out of search engines
		return { map, robots: 'noindex,nofollow' };
	} catch (cause) {
		console.error('Liquidation map unavailable:', cause instanceof Error ? cause.message : 'unknown error');
		error(503, 'The liquidation map is temporarily unavailable');
	}
}
