import { SOLANA_CHAIN_ID, decodeSolanaVaultAddress, isSolanaAddress, isSolanaVaultAddress } from './solana';

/**
 * Blockchain network metadata used for routing, display and explorer links.
 *
 * Multiple chains may share the same slug to appear grouped in listings and
 * statistics. For example, HyperEVM (999) and HyperCore (9999) both use slug
 * `'hyperliquid'` so they appear as a single "Hyperliquid" entry in chain
 * listings, while `getChain(chainId)` still returns chain-specific details
 * (e.g. different explorer URLs).
 *
 * @param id - Numeric chain ID (e.g. 1 for Ethereum, 999 for HyperEVM)
 * @param slug - URL-friendly identifier used in routes and logo lookup; chains
 *   sharing a slug are grouped together in listings and statistics
 * @param name - Human-readable display name
 * @param homepage - Chain project homepage URL
 * @param explorer - Block explorer base URL for address/transaction links
 * @param nativeCurrency - Symbol of the chain's native token (e.g. 'ETH', 'HYPE')
 * @param hasBackendData - Whether the chain has full backend oracle/price data;
 *   `false` means only indexed vaults and logos are available
 * @param sortOrder - Optional display ordering for fully supported chains;
 *   chains without a sortOrder are sorted alphabetically after sorted chains
 */
type ChainData = {
	id: number;
	slug: string;
	name: string;
	homepage: string;
	explorer: string;
	nativeCurrency: string;
	hasBackendData: boolean;
	sortOrder?: number;
};

export const DERIVE_V3_CHAIN_ID = 9993;

// Local registry of supported chains
export const chains = (() => {
	const arr = [
		// Fully supported chains (indexed on oracle / backend data)
		// Current sort order: arbitrum, base, ethereum, avalanche, polygon, binance, berachain, unichain
		{
			id: 1,
			slug: 'ethereum',
			name: 'Ethereum',
			homepage: 'https://ethereum.org',
			explorer: 'https://etherscan.io',
			nativeCurrency: 'ETH',
			hasBackendData: true,
			sortOrder: 3
		},
		{
			id: 56,
			slug: 'binance',
			name: 'BNB Smart Chain',
			homepage: 'https://www.bnbchain.org',
			explorer: 'https://bscscan.com',
			nativeCurrency: 'BNB',
			hasBackendData: true,
			sortOrder: 6
		},
		{
			id: 130,
			slug: 'unichain',
			name: 'Unichain',
			homepage: 'https://unichain.org',
			explorer: 'https://uniscan.xyz',
			nativeCurrency: 'ETH',
			hasBackendData: true,
			sortOrder: 8
		},
		{
			id: 137,
			slug: 'polygon',
			name: 'Polygon',
			homepage: 'https://polygon.technology',
			explorer: 'https://polygonscan.com',
			nativeCurrency: 'POL',
			hasBackendData: true,
			sortOrder: 5
		},
		{
			id: 8453,
			slug: 'base',
			name: 'Base',
			homepage: 'https://base.org',
			explorer: 'https://basescan.org',
			nativeCurrency: 'ETH',
			hasBackendData: true,
			sortOrder: 2
		},
		{
			id: 42161,
			slug: 'arbitrum',
			name: 'Arbitrum One',
			homepage: 'https://arbitrum.io',
			explorer: 'https://arbiscan.io',
			nativeCurrency: 'ETH',
			hasBackendData: true,
			sortOrder: 1
		},
		{
			id: 43114,
			slug: 'avalanche',
			name: 'Avalanche C-chain',
			homepage: 'https://www.avax.network',
			explorer: 'https://snowtrace.io',
			nativeCurrency: 'AVAX',
			hasBackendData: true,
			sortOrder: 4
		},
		{
			id: 80094,
			slug: 'berachain',
			name: 'Berachain',
			homepage: 'https://www.berachain.com',
			explorer: 'https://berascan.com',
			nativeCurrency: 'BERA',
			hasBackendData: true,
			sortOrder: 7
		},
		// Partially supported chains (indexed vaults, logos)
		// Reserved native Solana dataset; vault discovery only.
		{
			id: SOLANA_CHAIN_ID,
			slug: 'solana',
			name: 'Solana',
			homepage: 'https://solana.com',
			explorer: 'https://solscan.io',
			nativeCurrency: 'SOL',
			hasBackendData: false
		},
		{
			id: 10,
			slug: 'optimism',
			name: 'Optimism',
			homepage: 'https://www.optimism.io/',
			explorer: 'https://explorer.optimism.io',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 100,
			slug: 'gnosis',
			name: 'Gnosis',
			homepage: 'https://www.gnosis.io/',
			explorer: 'https://gnosisscan.io',
			nativeCurrency: 'XDAI',
			hasBackendData: false
		},
		{
			id: 143,
			slug: 'monad',
			name: 'Monad',
			homepage: 'https://www.monad.xyz/',
			explorer: 'https://monadscan.com',
			nativeCurrency: 'MON',
			hasBackendData: false
		},
		// Arc: Circle's stablecoin L1, uses USDC as the native gas token
		{
			id: 5042,
			slug: 'arc',
			name: 'Arc',
			homepage: 'https://www.arc.io/',
			explorer: 'https://explorer.arc.io',
			nativeCurrency: 'USDC',
			hasBackendData: false
		},
		{
			id: 4217,
			slug: 'tempo',
			name: 'Tempo',
			homepage: 'https://tempo.xyz/',
			explorer: 'https://explore.tempo.xyz',
			nativeCurrency: 'USD',
			hasBackendData: false
		},
		{
			id: 4663,
			slug: 'robinhood',
			name: 'Robinhood',
			homepage: 'https://robinhood.com/us/en/chain/',
			explorer: 'https://robinhoodchain.blockscout.com',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 146,
			slug: 'sonic',
			name: 'Sonic',
			homepage: 'https://www.soniclabs.com/',
			explorer: 'https://sonicscan.org',
			nativeCurrency: 'S',
			hasBackendData: false
		},
		{
			id: 325,
			slug: 'grvt',
			name: 'Grvt',
			homepage: 'https://grvt.io',
			explorer: 'https://grvt.io',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 480,
			slug: 'worldchain',
			name: 'World Chain',
			homepage: 'https://world.org/world-chain',
			explorer: 'https://worldscan.org',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 957,
			slug: 'derive',
			name: 'Derive',
			homepage: 'https://www.derive.xyz/',
			explorer: 'https://explorer.derive.xyz',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		// Derive V3: Synthetic chain ID for native exchange vaults.
		{
			id: DERIVE_V3_CHAIN_ID,
			slug: 'derive',
			name: 'Derive',
			homepage: 'https://www.derive.xyz/',
			explorer: 'https://explorer.derive.xyz',
			nativeCurrency: 'USD',
			hasBackendData: false
		},
		// Lighter: Synthetic chain created for Lighter perpetual DEX vaults
		{
			id: 9998,
			slug: 'lighter',
			name: 'Lighter',
			homepage: 'https://lighter.xyz',
			explorer: 'https://app.lighter.xyz/explorer',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		// Hibachi: Synthetic chain created for Hibachi perpetual DEX vaults
		{
			id: 9997,
			slug: 'hibachi',
			name: 'Hibachi',
			homepage: 'https://hibachi.xyz',
			explorer: 'https://hibachi.xyz',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		// ApeX: Synthetic chain created for ApeX perpetual DEX vaults
		{
			id: 9995,
			slug: 'apex',
			name: 'ApeX',
			homepage: 'https://www.apex.exchange',
			explorer: 'https://www.apex.exchange',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		// HyperEVM: The EVM varient of Hyperliquid
		{
			id: 999,
			slug: 'hyperliquid',
			name: 'Hyperliquid',
			homepage: 'https://hyperfoundation.org',
			explorer: 'https://hyperevmscan.io',
			nativeCurrency: 'HYPE',
			hasBackendData: false
		},
		// HyperCore: Synthetic chain created in eth_defi for native Hyperliquid vaults
		{
			id: 9999,
			slug: 'hyperliquid',
			name: 'Hyperliquid',
			homepage: 'https://hyperfoundation.org',
			explorer: 'https://hypurrscan.io',
			nativeCurrency: 'HYPE',
			hasBackendData: false
		},
		{
			id: 1868,
			slug: 'soneium',
			name: 'Soneium',
			homepage: 'https://soneium.org',
			explorer: 'https://soneium.blockscout.com',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 9745,
			slug: 'plasma',
			name: 'Plasma',
			homepage: 'https://www.plasma.to/',
			explorer: 'https://plasmascan.to',
			nativeCurrency: 'XLP',
			hasBackendData: false
		},
		{
			id: 5000,
			slug: 'mantle',
			name: 'Mantle',
			homepage: 'https://www.mantle.xyz/',
			explorer: 'https://mantlescan.xyz',
			nativeCurrency: 'MNT',
			hasBackendData: false
		},
		{
			id: 34443,
			slug: 'mode',
			name: 'Mode',
			homepage: 'https://www.mode.network',
			explorer: 'https://modescan.io',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 43111,
			slug: 'hemi',
			name: 'Hemi',
			homepage: 'ttps://hemi.xyz',
			explorer: 'https://explorer.hemi.xyz',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 59144,
			slug: 'linea',
			name: 'Linea',
			homepage: 'https://linea.build',
			explorer: 'https://lineascan.build',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 81457,
			slug: 'blast',
			name: 'Blast',
			homepage: 'https://blast.io',
			explorer: 'https://blastscan.io',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 98866,
			slug: 'plume',
			name: 'Plume',
			homepage: 'https://www.plume.org',
			explorer: 'https://explorer.plume.org',
			nativeCurrency: 'PLUME',
			hasBackendData: false
		},
		{
			id: 747474,
			slug: 'katana',
			name: 'Katana',
			homepage: 'https://katana.network',
			explorer: 'https://katanascan.com',
			nativeCurrency: 'ETH',
			hasBackendData: false
		},
		{
			id: 4326,
			slug: 'megaeth',
			name: 'MegaETH',
			homepage: 'https://megaeth.com',
			explorer: 'https://mega.etherscan.io',
			nativeCurrency: 'ETH',
			hasBackendData: false
		}
	] as const satisfies ChainData[];

	// sort chains by sortOrder if present, falling back to alphabetical by name
	return arr.toSorted((a: ChainData, b: ChainData) => {
		const aOrder = a.sortOrder ?? Infinity;
		const bOrder = b.sortOrder ?? Infinity;
		if (aOrder !== bOrder) return aOrder - bOrder;
		return a.name.localeCompare(b.name);
	});
})();

export type Chain = (typeof chains)[number];

const HYPEREVM_CHAIN_ID = 999;

/**
 * Get a chain by id or slug
 */
export function getChain(identifier: Maybe<number | string>) {
	return chains.find(({ id, slug }) => id === identifier || slug === identifier);
}

/** One entry per slug for pages and links that use the slug as their identity. */
export const canonicalChains = chains.filter((chain) => getChain(chain.slug) === chain);

/**
 * Return the human-readable name for an individual chain.
 *
 * Chain groups can share a name while individual vaults identify their network
 * or exchange venue.
 */
export function getChainDisplayName(identifier: Maybe<number | string>): string {
	const chain = getChain(identifier);
	if (!chain) return typeof identifier === 'number' ? `Chain ${identifier}` : 'Unknown chain';
	if (chain.id === DERIVE_V3_CHAIN_ID) return 'Derive V3';
	return chain.id === HYPEREVM_CHAIN_ID ? 'HyperEVM' : chain.name;
}

/**
 * Get all chains sharing a slug (e.g. both HyperEVM and HyperCore have slug 'hyperliquid').
 */
export function getChainsBySlug(slug: string): ChainData[] {
	return chains.filter((c) => c.slug === slug);
}

/**
 * Whether a chain ID belongs to a perpetual futures DEX venue.
 *
 * Synthetic perp DEX "chains" (e.g. HyperCore 9999, Lighter 9998, Hibachi 9997,
 * ApeX 9995) are modelled in the reserved 9900–9999 chain ID range rather than
 * being real blockchains. The native Solana dataset (9992) is excluded.
 */
export function isPerpDexChainId(chainId: Maybe<number>): boolean {
	return chainId != null && chainId !== SOLANA_CHAIN_ID && chainId >= 9900 && chainId <= 9999;
}

/**
 * Extract explorer URL from Chain object and append address or transaction path
 */
export function getExplorerUrl(chain: Maybe<Chain>, hash: string) {
	const baseUrl = chain?.explorer ?? 'https://blockscan.com';

	if (chain?.id === DERIVE_V3_CHAIN_ID) {
		const vaultId = /^derive-v3-vault-(\d+)$/.exec(hash)?.[1];
		if (vaultId) return `https://app.derive.xyz/vaults/${vaultId}`;
	}

	if (chain?.id === SOLANA_CHAIN_ID) {
		const account = isSolanaVaultAddress(hash) ? decodeSolanaVaultAddress(hash) : hash;
		return isSolanaAddress(account) ? `${baseUrl}/account/${account}` : baseUrl;
	}

	let path = '';
	if (hash.startsWith('0x') && hash.length === 42) {
		path = `/address/${hash}`;
	} else if (hash.startsWith('0x') && hash.length === 66) {
		path = `/tx/${hash}`;
	}
	return `${baseUrl}${path}`;
}
