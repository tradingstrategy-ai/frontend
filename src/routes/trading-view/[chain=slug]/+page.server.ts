import { error, redirect } from '@sveltejs/kit';
import { getChain } from '$lib/helpers/chain';

/**
 * The DEX chain overview has been retired; send visitors to the vaults on the same chain.
 *
 * Single-segment paths that are not chains (`/trading-view/exchanges`, `/trading-view/trading-pairs`)
 * also land here because any slug matches, so they get the same 410 as the rest of the
 * retired explorer (see `../[...retired]`).
 */
export function load({ params }) {
	if (!getChain(params.chain)) error(410, 'DEX market data pages have been retired');
	redirect(301, `/vaults/chains/${params.chain}`);
}
