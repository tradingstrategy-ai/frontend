/**
 * Browser-safe listing definitions and scope predicates.
 *
 * Route loaders and the continuation endpoint use these definitions to ensure
 * that a URL can only narrow its declared listing population.
 */
import { getChainsBySlug } from '$lib/helpers/chain';
import {
	DEFAULT_TVL_KEY,
	MAX_SUMMARY_TVL_USD,
	UNKNOWN_VAULT_PROTOCOL_SLUG,
	isBlacklisted,
	isPermissionedVault,
	isUnknownVaultProtocol
} from '../helpers';
import type { VaultInfo } from '../schemas';
import type { VaultListingOptions } from './query';
import type { VaultListingQueryDefaults } from './state';

export const vaultListingKeys = [
	'top',
	'all',
	'high-tvl',
	'new-vaults',
	'negative',
	'blacklisted',
	'whitelisted',
	'chain',
	'protocol',
	'stablecoin',
	'curator',
	'curator-btc',
	'curator-eth',
	'category',
	'tokenised-funds',
	'international',
	'core3-ratings',
	'xerberus-ratings'
] as const;

export type VaultListingKey = (typeof vaultListingKeys)[number];

export interface VaultListingDefinition {
	key: VaultListingKey;
	defaults: VaultListingQueryDefaults;
	options: VaultListingOptions;
	requiresScope: boolean;
}

const commonOptions: VaultListingOptions = {
	includeBlacklisted: false,
	filterTvl: false,
	showFilters: true,
	tvlThreshold: 50_000,
	includeBlacklistedInStats: false
};

const curatorDefaults = { tvl: 'any', sort: 'tvl', unknown: false };

export const vaultListingDefinitions: Record<VaultListingKey, VaultListingDefinition> = {
	top: { key: 'top', defaults: { tvl: DEFAULT_TVL_KEY }, options: commonOptions, requiresScope: false },
	all: {
		key: 'all',
		defaults: { tvl: '10k', risk: 1 },
		options: { ...commonOptions, includeBlacklisted: true },
		requiresScope: false
	},
	'high-tvl': { key: 'high-tvl', defaults: { tvl: '2m' }, options: commonOptions, requiresScope: false },
	'new-vaults': { key: 'new-vaults', defaults: { tvl: '10k', age: 1 }, options: commonOptions, requiresScope: false },
	negative: {
		key: 'negative',
		defaults: { tvl: '10k', mr: 'neg', sort: '1m-ann', direction: 'asc' },
		options: commonOptions,
		requiresScope: false
	},
	blacklisted: {
		key: 'blacklisted',
		defaults: { tvl: 'any', risk: 0, unknown: false, sort: 'tvl', direction: 'desc' },
		options: {
			...commonOptions,
			includeBlacklisted: true,
			includeBlacklistedInStats: true,
			maxSummaryTvlUsd: MAX_SUMMARY_TVL_USD
		},
		requiresScope: false
	},
	whitelisted: {
		key: 'whitelisted',
		defaults: { tvl: 'any', risk: 1, unknown: false, sort: 'tvl', direction: 'desc' },
		options: {
			...commonOptions,
			includeBlacklisted: true,
			includeBlacklistedInStats: true
		},
		requiresScope: false
	},
	chain: { key: 'chain', defaults: { tvl: '10k' }, options: commonOptions, requiresScope: true },
	protocol: {
		key: 'protocol',
		defaults: { tvl: '10k', unknown: false, amm: false },
		options: commonOptions,
		requiresScope: true
	},
	stablecoin: {
		key: 'stablecoin',
		defaults: { tvl: '10k', unknown: false },
		options: commonOptions,
		requiresScope: true
	},
	curator: {
		key: 'curator',
		defaults: curatorDefaults,
		options: commonOptions,
		requiresScope: true
	},
	'curator-btc': { key: 'curator-btc', defaults: curatorDefaults, options: commonOptions, requiresScope: true },
	'curator-eth': { key: 'curator-eth', defaults: curatorDefaults, options: commonOptions, requiresScope: true },
	category: {
		key: 'category',
		defaults: { tvl: '10k', unknown: false, amm: false },
		options: commonOptions,
		requiresScope: true
	},
	'tokenised-funds': {
		key: 'tokenised-funds',
		defaults: { tvl: '10k', unknown: false },
		options: commonOptions,
		requiresScope: false
	},
	international: {
		key: 'international',
		defaults: { tvl: '10k', unknown: false },
		options: commonOptions,
		requiresScope: false
	},
	'core3-ratings': {
		key: 'core3-ratings',
		defaults: { tvl: 'any', unknown: false, amm: false, sort: 'provider_risk_rating', direction: 'asc' },
		options: { ...commonOptions, showFilters: false, ratingProvider: 'core3' },
		requiresScope: false
	},
	'xerberus-ratings': {
		key: 'xerberus-ratings',
		defaults: { tvl: 'any', unknown: false, amm: false, sort: 'provider_risk_rating', direction: 'desc' },
		options: { ...commonOptions, showFilters: false, ratingProvider: 'xerberus' },
		requiresScope: false
	}
};

export function isVaultListingKey(value: string | null): value is VaultListingKey {
	return value != null && (vaultListingKeys as readonly string[]).includes(value);
}

export function getVaultListingDefinition(key: VaultListingKey): VaultListingDefinition {
	return vaultListingDefinitions[key];
}

export function getCuratorCryptoFamily(key: VaultListingKey) {
	if (key === 'curator-btc') return 'btc';
	if (key === 'curator-eth') return 'eth';
	return null;
}

/** Resolve dynamic defaults which are part of an immutable route definition. */
export function getVaultListingDefaults(key: VaultListingKey, scope?: string): VaultListingQueryDefaults {
	if (key === 'chain' && scope === 'robinhood') return { ...vaultListingDefinitions[key].defaults, tvl: 'any' };
	if (key === 'protocol' && scope === 'apex') {
		return { ...vaultListingDefinitions[key].defaults, tvl: 'any', sort: 'tvl', direction: 'desc' };
	}
	if (key === 'protocol' && scope === 'derive') return { ...vaultListingDefinitions[key].defaults, tvl: '500' };
	// Lower floor so small Curve LlamaLend markets are listed, e.g.
	// https://www.curve.finance/lend/ethereum/markets/0x195c8aBf5253bf53ed4476997c7F7069566F2373
	if (key === 'protocol' && scope === 'llama-lend') return { ...vaultListingDefinitions[key].defaults, tvl: '5k' };
	return vaultListingDefinitions[key].defaults;
}

/** Apply a definition's fixed scope before interactive filters are considered. */
export function filterVaultListingScope(vaults: VaultInfo[], key: VaultListingKey, scope?: string): VaultInfo[] {
	switch (key) {
		case 'blacklisted':
			return vaults.filter(isBlacklisted);
		case 'whitelisted':
			return vaults.filter(isPermissionedVault);
		case 'chain': {
			if (!scope) return [];
			const chainIds = new Set(getChainsBySlug(scope).map((chain) => chain.id));
			return vaults.filter((vault) => chainIds.has(vault.chain_id));
		}
		case 'protocol':
			if (!scope) return [];
			return vaults.filter((vault) =>
				scope === UNKNOWN_VAULT_PROTOCOL_SLUG ? isUnknownVaultProtocol(vault) : vault.protocol_slug === scope
			);
		case 'stablecoin':
			return scope ? vaults.filter((vault) => vault.denomination_slug === scope) : [];
		case 'curator':
			return scope ? vaults.filter((vault) => vault.curator_slug === scope && vault.stablecoinish) : [];
		case 'curator-btc':
		case 'curator-eth':
			return [];
		case 'category':
			return scope ? vaults.filter((vault) => (vault.strategy_tags ?? []).includes(scope)) : [];
		case 'tokenised-funds':
			return vaults.filter((vault) => vault.flags.includes('tokenised_fund'));
		case 'international':
			// International listings need denomination-rate enrichment, performed by
			// the server resolver. Do not accidentally expose the unscoped dataset.
			return [];
		default:
			return vaults;
	}
}
