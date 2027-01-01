import { error } from '@sveltejs/kit';

/**
 * The DEX market data explorer (exchanges, trading pairs, tokens, lending reserves, top lists
 * and backtesting datasets) has been retired. Answer 410 Gone, rather than redirecting to an
 * unrelated page, so search engines drop these URLs instead of treating them as soft 404s.
 *
 * More specific routes in this directory keep working: the vault redirects under
 * `vaults/` and `[chain=slug]/vaults/`, the chain redirects and `api`.
 */
export function load() {
	error(410, 'DEX market data pages have been retired');
}
