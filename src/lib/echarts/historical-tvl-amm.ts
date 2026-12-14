import { isAmmPoolLikeVault } from '$lib/top-vaults/helpers';
import type { VaultInfo } from '$lib/top-vaults/schemas';
import { isGmxStablecoinSymbol } from '$lib/top-vaults/vault-price-benchmarks';

/**
 * Identify two-asset AMM pools with exposure to at least one non-stablecoin.
 *
 * @param vault Vault metadata. GMX exports the pool assets in its name, while
 * YieldBasis LPs represent crypto/crvUSD pools. Both may account for NAV in USD.
 */
export function isHistoricalTvlAmmPool(vault: Pick<VaultInfo, 'features' | 'name' | 'strategy_tags'>): boolean {
	if (!isAmmPoolLikeVault(vault) || vault.strategy_tags?.includes('amm_stablecoin')) return false;
	if (vault.features.includes('yield_basis_lt')) return true;
	if (!vault.features.includes('gmx_gm') && !vault.features.includes('gmx_glv')) return false;

	// GMX puts the index asset before the bracketed pool pair and may append an address suffix.
	const pair = vault.name.match(/^(?:GM |GLV )[^[]*\[([^\][\s-]+)-([^\][\s-]+)\]/);
	if (!pair) return false;

	const [, left, right] = pair;
	return left.toLowerCase() !== right.toLowerCase() && !(isGmxStablecoinSymbol(left) && isGmxStablecoinSymbol(right));
}
