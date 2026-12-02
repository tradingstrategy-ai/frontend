import { isVaultIndexable as isVaultMetricsIndexable } from '$lib/explorer/indexing';
import type { StablecoinMetadata } from '$lib/stablecoin-metadata/schemas';
import type {
	Core3Pol,
	Core3Protocol,
	CuratorInfo,
	DenominationTokenRate,
	FeeMode,
	SlimVaultInfo,
	VaultInfo,
	VaultListingRow,
	VaultListingTokenRateKey
} from './schemas';
import {
	slimVaultKeys,
	vaultListingCore3Keys,
	vaultListingPeriodMetricKeys,
	vaultListingPeriods,
	vaultListingRowKeys,
	vaultListingTokenRateKeys,
	vaultListingXerberusKeys
} from './schemas';
import { resolve } from '$app/paths';
import { vaultSparklinesUrl } from '$lib/config';
import { capitalize, isNumber } from '$lib/helpers/formatters';
import { pick } from '$lib/helpers/object';
import { getChain } from '$lib/helpers/chain';
import { OFFCHAIN_USD_DENOMINATION, OFFCHAIN_USD_STABLECOIN_SLUG } from '$lib/stablecoin-metadata/helpers';

/**
 * Strip a full vault object to only the fields needed for listing/summary views.
 */
export function slimVault(vault: VaultInfo): SlimVaultInfo {
	return pick(vault, slimVaultKeys);
}

const listingPeriods: ReadonlySet<string> = new Set(vaultListingPeriods);

/**
 * Pick the logo URL to show for a curator, preferring the theme-neutral variant.
 *
 * @param curator curator metadata record, if any
 */
export function getCuratorLogoUrl(curator: Pick<CuratorInfo, 'logos'> | undefined): string | null {
	const logos = curator?.logos;
	return logos?.generic ?? logos?.light ?? logos?.dark ?? null;
}

/**
 * Project a full vault record to the fields the listing table renders.
 *
 * Applied server-side to the initial listing batch and to every continuation page
 * so the browser never receives the full record per row (see `vaultListingRowKeys`
 * for what is kept and why). The curator registry is not shipped to listing pages,
 * so the curator logo is resolved here and carried on the row.
 *
 * @param vault complete vault record from the server-cached export
 * @param curators curator registry keyed by slug, from the same export
 */
export function toVaultListingRow(vault: VaultInfo, curators: Record<string, CuratorInfo> = {}): VaultListingRow {
	const rate = vault.denomination_token_rate;
	return {
		...pick(vault, vaultListingRowKeys),
		denomination_token_rate: rate ? pick(rate, vaultListingTokenRateKeys) : null,
		core3: vault.core3 ? pick(vault.core3, vaultListingCore3Keys) : vault.core3,
		xerberus: vault.xerberus ? pick(vault.xerberus, vaultListingXerberusKeys) : vault.xerberus,
		curator_logo_url: vault.curator_slug ? getCuratorLogoUrl(curators[vault.curator_slug]) : null,
		period_results: vault.period_results
			.filter((metrics) => listingPeriods.has(metrics.period.toLowerCase()))
			.map((metrics) => pick(metrics, vaultListingPeriodMetricKeys))
	};
}

const HYPERCORE_CHAIN_ID = 9999;
const KINEXYS_PROTOCOL_SLUG = 'kinexys';
export const UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME = 'Unknown vault protocol';
/** Canonical group for vault records whose underlying protocol is not identified. */
export const UNKNOWN_VAULT_PROTOCOL_SLUG = 'unknown';
const UNKNOWN_VAULT_PROTOCOL_NAMES = new Set(['unknown', UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME.toLowerCase()]);
const UNKNOWN_VAULT_PROTOCOL_SLUGS = new Set([
	UNKNOWN_VAULT_PROTOCOL_SLUG,
	'erc-4626',
	'protocol-not-yet-identified',
	'unknown-erc-7450'
]);

/**
 * Raw USD and Kinexys vault balances are denominated in off-chain USD dollars,
 * not in an on-chain stablecoin. Normalise them to one shared denomination so
 * they are presented consistently in every vault view and chart.
 *
 * @param vault vault whose denomination may need normalising
 */
export function normaliseOffchainUsdVaultDenomination(vault: VaultInfo): VaultInfo {
	// All off-chain USD accounting denominations must use this one shared presentation.
	const isOffchainUsd =
		vault.protocol_slug === KINEXYS_PROTOCOL_SLUG || vault.denomination.trim().toLowerCase() === 'usd';
	if (!isOffchainUsd) return vault;

	return {
		...vault,
		denomination: OFFCHAIN_USD_DENOMINATION,
		normalised_denomination: OFFCHAIN_USD_DENOMINATION,
		denomination_slug: OFFCHAIN_USD_STABLECOIN_SLUG,
		denomination_token_address: null,
		denomination_token_rate: null
	};
}

/** Canonicalise every recognised unknown-protocol source variant at ingestion. */
export function normaliseVaultProtocol(vault: VaultInfo): VaultInfo {
	if (!isUnknownVaultProtocol(vault)) return vault;
	if (vault.protocol === UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME && vault.protocol_slug === UNKNOWN_VAULT_PROTOCOL_SLUG) {
		return vault;
	}

	return {
		...vault,
		protocol: UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME,
		protocol_slug: UNKNOWN_VAULT_PROTOCOL_SLUG
	};
}

/** Minimum TVL threshold for vault group breakdown pages */
export const MIN_TVL_THRESHOLD = 10_000;

/** Default TVL threshold - global and per-chain */
export const DEFAULT_TVL_THRESHOLD = 50_000;
/** Maximum TVL value included in listing summary totals. Higher values are treated as broken scanner data. */
export const MAX_SUMMARY_TVL_USD = 1_000_000_000;
// prettier-ignore
const CHAIN_TVL_THRESHOLD_OVERRIDES = new Map([
  [HYPERCORE_CHAIN_ID, 1_000_000]
]);

/** TVL filter option with support for chain-specific overrides */
export interface TvlFilterOption {
	key: string;
	/** Short label shown when dropdown is collapsed */
	label: string;
	/** Full label shown in the dropdown option list */
	optionLabel: string;
	/** Default TVL threshold in USD */
	value: number;
	/** Optional per-chain threshold overrides (chain_id → threshold) */
	chainOverrides?: Record<number, number>;
}

export const tvlFilterOptions: TvlFilterOption[] = [
	{ key: 'any', label: 'Any', optionLabel: 'Any', value: 0 },
	{ key: '500', label: '$500', optionLabel: '$500', value: 500 },
	{ key: '5k', label: '$5k', optionLabel: '$5k', value: 5_000 },
	{ key: '10k', label: '$10k', optionLabel: '$10k', value: 10_000 },
	{
		key: '50k-hl',
		label: '$50k*',
		optionLabel: '$50k, and >$1M for Hyperliquid vaults',
		value: 50_000,
		chainOverrides: { [HYPERCORE_CHAIN_ID]: 1_000_000 }
	},
	{ key: '50k', label: '$50k', optionLabel: '$50k', value: 50_000 },
	{ key: '250k', label: '$250k', optionLabel: '$250k', value: 250_000 },
	{ key: '1m', label: '$1M', optionLabel: '$1M', value: 1_000_000 },
	{ key: '2m', label: '$2M', optionLabel: '$2M', value: 2_000_000 },
	{ key: '10m', label: '$10M', optionLabel: '$10M', value: 10_000_000 }
];

export const DEFAULT_TVL_KEY = '50k-hl';

export const ageFilterOptions = [
	{ label: 'Any', value: 0, maxAge: Infinity },
	{ label: 'Younger than 3 months', value: 0, maxAge: 0.25 },
	{ label: 'Younger than 1 year', value: 0, maxAge: 1 },
	{ label: '3 months', value: 0.25, maxAge: Infinity },
	{ label: '6 months', value: 0.5, maxAge: Infinity },
	{ label: '1 year', value: 1, maxAge: Infinity },
	{ label: '2 years', value: 2, maxAge: Infinity }
];

export const riskFilterOptions = [
	{ label: 'Blacklisted', optionLabel: 'Blacklisted or safer', minValue: 0, maxValue: 999 },
	{ label: 'Dangerous', optionLabel: 'Dangerous or safer', minValue: 0, maxValue: 50 },
	{ label: 'Severe', optionLabel: 'Severe or safer', minValue: 0, maxValue: 40 },
	{ label: 'High', optionLabel: 'High or safer', minValue: 0, maxValue: 30 },
	{ label: 'High risk only', optionLabel: 'High risk only', minValue: 30, maxValue: 50 },
	{ label: 'Low', optionLabel: 'Low or safer', minValue: 0, maxValue: 20 },
	{ label: 'Minimal', optionLabel: 'Minimal or safer', minValue: 0, maxValue: 10 },
	{ label: 'Negligible', optionLabel: 'Negligible only', minValue: 0, maxValue: 1 }
];

export const XERBERUS_SCORE_COLOURS = {
	lowRisk: '#34d399',
	moderate: '#fbbf24',
	elevated: '#f87171'
} as const;

export type XerberusScoreBand = 'Low risk' | 'Moderate' | 'Elevated';

export function getXerberusScoreBand(score: number | null | undefined): XerberusScoreBand | null {
	if (score == null || !Number.isFinite(score)) return null;
	if (score >= 0.7) return 'Low risk';
	if (score >= 0.4) return 'Moderate';
	return 'Elevated';
}

export function getXerberusScoreColour(score: number | null | undefined): string | null {
	const band = getXerberusScoreBand(score);
	if (band === 'Low risk') return XERBERUS_SCORE_COLOURS.lowRisk;
	if (band === 'Moderate') return XERBERUS_SCORE_COLOURS.moderate;
	if (band === 'Elevated') return XERBERUS_SCORE_COLOURS.elevated;
	return null;
}

export function formatXerberusScore(score: number | null | undefined): string {
	if (score == null || !Number.isFinite(score)) return '–';
	return Math.round(score * 100).toString();
}

interface UpperBoundFilterOption {
	key: string;
	label: string;
	optionLabel: string;
	/** Decimal threshold; each filter defines whether equality passes. Infinity disables filtering. */
	value: number;
}

export interface MonthlyReturnFilterOption {
	key: string;
	label: string;
	optionLabel: string;
	/**
	 * Filter mode:
	 * - 'any': no filter
	 * - 'lt': vault annualised 1M return < threshold
	 * - 'gt': vault annualised 1M return > threshold
	 * - 'gt-treasury': vault annualised 1M return > treasury note rate
	 */
	mode: 'any' | 'lt' | 'gt' | 'gt-treasury';
	/** Threshold as a decimal (e.g. 0.05 = 5%). Ignored for 'any' and 'gt-treasury' modes */
	value: number;
}

export const monthlyReturnFilterOptions: MonthlyReturnFilterOption[] = [
	{ key: 'any', label: 'Any', optionLabel: 'Any', mode: 'any', value: 0 },
	{ key: 'neg', label: '< 0%', optionLabel: '< 0%', mode: 'lt', value: 0 },
	{ key: 'treasury', label: '> US Treasury', optionLabel: '> US Treasury note', mode: 'gt-treasury', value: 0 },
	{ key: '5', label: '> 5%', optionLabel: '> 5%', mode: 'gt', value: 0.05 },
	{ key: '10', label: '> 10%', optionLabel: '> 10%', mode: 'gt', value: 0.1 }
];

/**
 * Get the annualised 1-month return for a vault (net if available, otherwise gross).
 */
export function getMonthlyReturn(vault: Pick<VaultInfo, 'one_month_cagr_net' | 'one_month_cagr'>): number | null {
	return vault.one_month_cagr_net ?? vault.one_month_cagr ?? null;
}

export const ddFilterOptions: UpperBoundFilterOption[] = [
	{ key: '0.1', label: '0.1%', optionLabel: '0.1% or less', value: 0.001 },
	{ key: '1', label: '1%', optionLabel: '1% or less', value: 0.01 },
	{ key: '3', label: '3%', optionLabel: '3% or less', value: 0.03 },
	{ key: '5', label: '5%', optionLabel: '5% or less', value: 0.05 },
	{ key: '10', label: '10%', optionLabel: '10% or less', value: 0.1 },
	{ key: '20', label: '20%', optionLabel: '20% or less', value: 0.2 },
	{ key: 'any', label: 'Any', optionLabel: 'Any', value: Infinity }
];

export const volatilityFilterOptions: UpperBoundFilterOption[] = [
	{ key: 'any', label: 'Any', optionLabel: 'Any', value: Infinity },
	{ key: '5', label: 'Less than 5%', optionLabel: 'Less than 5%', value: 0.05 },
	{ key: '10', label: 'Less than 10%', optionLabel: 'Less than 10%', value: 0.1 },
	{ key: '25', label: 'Less than 25%', optionLabel: 'Less than 25%', value: 0.25 },
	{ key: '50', label: 'Less than 50%', optionLabel: 'Less than 50%', value: 0.5 }
];

/**
 * Return whether a vault's three-month annualised volatility passes a strict upper bound.
 *
 * @param volatility - Annualised volatility as a decimal, or no measurement.
 * @param upperBound - Exclusive decimal threshold; Infinity disables filtering.
 */
export function matchesVolatilityFilter(volatility: number | null | undefined, upperBound: number): boolean {
	return upperBound === Infinity || (volatility != null && volatility < upperBound);
}

/**
 * Extract lifetime max drawdown from a vault's period_results.
 *
 * @returns a non-positive number (e.g. -0.05 for -5%) or null if unavailable
 */
export function getLifetimeMaxDrawdown(vault: Pick<VaultListingRow, 'period_results'>): number | null {
	return vault.period_results?.find((p) => p.period.toLowerCase() === 'lifetime')?.max_drawdown ?? null;
}

/**
 * Resolve path to vault details page for a given vault
 */
export function resolveVaultDetails(vault: Pick<VaultInfo, 'vault_slug'>) {
	return resolve(`/vaults/${vault.vault_slug}`);
}

/**
 * Determine if vault is blacklisted.
 */
export function isBlacklisted(vault: Pick<VaultInfo, 'risk_numeric'> & Partial<Pick<VaultInfo, 'risk'>>) {
	return vault.risk_numeric === 999 || vault.risk?.toLowerCase() === 'blacklisted';
}

/**
 * A NAV figure in USD for the indexing decision, or `null` when no confirmed rate exists.
 *
 * Unlike `getVaultDenominationUsdRate`, which assumes $1 for unrecognised denominations so
 * that display totals still add up, this returns `null` unless the rate is explicit, the
 * denomination is recognised as USD, or the backend flags the vault as stablecoin-denominated.
 * A WETH vault with a NAV of 3 must not be read as "$3 of TVL" and dropped from the index.
 */
function getVaultIndexingTvlUsd(
	vault: VaultWithRate & Pick<VaultInfo, 'stablecoinish'>,
	nav: number | null | undefined
): number | null {
	if (nav == null || !Number.isFinite(nav)) return null;
	const explicitRate = vault.denomination_token_rate?.usd_rate;
	if (isFinitePositiveNumber(explicitRate)) return nav * explicitRate;
	const currency = getVaultDenominationCurrency(vault);
	if (currency === 'usd' || (currency == null && vault.stablecoinish)) return nav;
	return null;
}

/**
 * Should the detail page of this vault be indexed by search engines?
 *
 * Adapter over `isVaultMetricsIndexable`: converts TVL to USD (so the vault should already
 * carry its denomination rate, see `withVaultDenominationTokenRate`) and classifies the
 * protocol and blacklist status.
 */
export function isVaultIndexable(
	vault: Pick<
		VaultInfo,
		'name' | 'current_nav' | 'peak_nav' | 'denomination_token_rate' | 'protocol' | 'risk_numeric' | 'stablecoinish'
	> &
		Partial<Pick<VaultInfo, 'protocol_slug' | 'risk'>> &
		Partial<VaultDenominationFields>
): boolean {
	return isVaultMetricsIndexable({
		name: vault.name,
		current_tvl_usd: getVaultIndexingTvlUsd(vault, vault.current_nav),
		peak_tvl_usd: getVaultIndexingTvlUsd(vault, vault.peak_nav),
		unknown_protocol: isUnknownVaultProtocol(vault),
		blacklisted: isBlacklisted(vault)
	});
}

/** Whether the vault requires permission before deposits can be made. */
export function isPermissionedVault(vault: Pick<VaultInfo, 'whitelist'>) {
	return vault.whitelist?.status === 'whitelisted';
}

/** Return whether a protocol's vault listings should use pool terminology. */
export function isPoolProtocol(protocolSlug: string | null | undefined): boolean {
	return protocolSlug === 'gmx' || protocolSlug === 'yieldbasis';
}

type VaultProtocolIdentity =
	| { protocol: string | null | undefined; protocol_slug?: string | null }
	| { protocol?: string | null; protocol_slug: string | null | undefined };

/**
 * Whether a vault belongs in the combined unknown-protocol group.
 *
 * This is the canonical classification path for full vaults and callers that
 * only have a protocol slug. Explicit unknown values in either field take
 * precedence over recognised values in the other. A blank slug alone is
 * unknown, but does not override a recognised protocol name.
 */
export function isUnknownVaultProtocol(vault: VaultProtocolIdentity): boolean {
	const protocol = vault.protocol?.trim().toLowerCase();
	const protocolSlug = vault.protocol_slug?.trim().toLowerCase();

	if (vault.protocol !== undefined && (!protocol || protocol.startsWith('<'))) return true;
	if (protocol && UNKNOWN_VAULT_PROTOCOL_NAMES.has(protocol)) return true;
	if (protocolSlug && UNKNOWN_VAULT_PROTOCOL_SLUGS.has(protocolSlug)) return true;
	return vault.protocol === undefined && !protocolSlug;
}

const FRONTPAGE_RISK_FILTER = riskFilterOptions.find((option) => option.label === 'Severe');

/**
 * Check if vault is eligible for the frontpage Top DeFi Vaults widget.
 */
export function isEligibleFrontpageVault(
	vault: Pick<VaultInfo, 'protocol' | 'risk_numeric'> & Partial<Pick<VaultInfo, 'protocol_slug' | 'risk'>>
) {
	if (!FRONTPAGE_RISK_FILTER) return false;
	if (isUnknownVaultProtocol(vault)) return false;
	if (isBlacklisted(vault)) return false;
	if (vault.risk_numeric == null) return false;

	return vault.risk_numeric >= FRONTPAGE_RISK_FILTER.minValue && vault.risk_numeric <= FRONTPAGE_RISK_FILTER.maxValue;
}

export function getProtocolDisplayName(protocol: string | null | undefined, protocolSlug?: string | null): string {
	if (isUnknownVaultProtocol({ protocol, protocol_slug: protocolSlug })) return UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME;
	return protocol ?? UNKNOWN_VAULT_PROTOCOL_DISPLAY_NAME;
}

/**
 * Return the protocol name for an individual vault without changing the
 * protocol slug used for grouping.
 */
export function getVaultProtocolDisplayName(vault: Pick<VaultInfo, 'protocol' | 'protocol_slug' | 'chain_id'>): string {
	const displayName = getProtocolDisplayName(vault.protocol, vault.protocol_slug);
	if (vault.protocol_slug === 'lighter' && getChain(vault.chain_id)?.slug === 'robinhood') {
		return 'Lighter Robinhood';
	}
	return displayName;
}

/** Return whether an asset is an AMM pool or AMM-like vault. */
export function isAmmPoolLikeVault(vault: Pick<VaultInfo, 'features'>): boolean {
	return vault.features.includes('amm_pool_like');
}

/** Return the user-facing type of a vault-like asset. */
export function getVaultAssetType(vault: Pick<VaultInfo, 'flags' | 'features'>): 'vault' | 'pool' | 'tokenised fund' {
	if (vault.flags.includes('tokenised_fund')) return 'tokenised fund';
	if (isAmmPoolLikeVault(vault)) return 'pool';
	return 'vault';
}

/**
 * Get Morpho warning types by source severity, with a fallback for older exports.
 * @param vault vault warning metadata and risk classification
 */
export function getMorphoFlags(vault: Pick<VaultInfo, 'other_data' | 'risk' | 'risk_numeric'>) {
	const data = vault.other_data;
	if (!data) return { red: [], yellow: [] };

	const displayFlags = data.vault_display_flags?.filter((flag) => flag.source === 'morpho');
	if (displayFlags?.length) {
		return {
			red: [...new Set(displayFlags.filter((flag) => flag.severity === 'red').map((flag) => flag.type))],
			yellow: [...new Set(displayFlags.filter((flag) => flag.severity === 'yellow').map((flag) => flag.type))]
		};
	}

	if (data.morpho_red_flags?.length || data.morpho_yellow_flags?.length) {
		return {
			red: [...new Set(data.morpho_red_flags)],
			yellow: [...new Set(data.morpho_yellow_flags)]
		};
	}

	const legacyFlags = [...new Set([...data.morpho_vault_flags, ...data.morpho_market_flags])];
	return isBlacklisted(vault) ? { red: legacyFlags, yellow: [] } : { red: [], yellow: legacyFlags };
}

/**
 * Check if vault has good operational status (deposits and redemptions are both open)
 */
export function isGoodVaultStatus(
	vault: Pick<VaultInfo, 'deposit_closed_reason' | 'redemption_closed_reason'>
): boolean {
	return vault.deposit_closed_reason == null && vault.redemption_closed_reason == null;
}

/**
 * Whether a vault is no longer accepting deposits because its capacity is full.
 *
 * The upstream export expresses this through the human-readable deposit-closed
 * reason. Accept both its standard wording and the equivalent camel-case
 * `depositCap()` form emitted by Upshift.
 *
 * @param vault vault operational metadata
 */
export function isVaultDepositCapped(vault: Pick<VaultInfo, 'deposit_closed_reason'>): boolean {
	return /deposit\s*cap(?:\(\))?\s+(?:has\s+been\s+)?reached/i.test(vault.deposit_closed_reason ?? '');
}

/**
 * Check if vault meets minimum TVL threshold
 */
export function meetsMinTvl(vault: Pick<VaultInfo, 'current_nav'>, threshold = MIN_TVL_THRESHOLD) {
	return (vault.current_nav ?? 0) >= threshold;
}

/**
 * Check if vault meets default TVL thresholds (with custom chain overrides)
 */
export function meetsDefaultTvl(vault: Pick<VaultInfo, 'current_nav' | 'chain_id'>) {
	const threshold = CHAIN_TVL_THRESHOLD_OVERRIDES.get(vault.chain_id) ?? DEFAULT_TVL_THRESHOLD;
	return (vault.current_nav ?? 0) >= threshold;
}

/**
 * The rate fields the TVL and denomination helpers read. Listing rows carry only these
 * (`vaultListingTokenRateKeys`); full vault records satisfy the type too.
 */
type RateFields = { denomination_token_rate: Pick<DenominationTokenRate, VaultListingTokenRateKey> | null };
type VaultDenominationFields = Pick<VaultInfo, 'denomination' | 'normalised_denomination' | 'denomination_slug'> &
	RateFields;
type VaultWithRate = RateFields & Partial<VaultDenominationFields>;
type VaultWithNavAndRate = Pick<VaultInfo, 'current_nav'> & RateFields;
type VaultWithPeakNavAndRate = Pick<VaultInfo, 'peak_nav'> & RateFields;

export interface CurrencyUsdRate {
	rate: number;
	fetchedAt: string | null;
}

const nonUsdCurrencyCodes = ['eur', 'gbp', 'jpy', 'cad', 'chf', 'aud', 'try', 'sgd', 'brl', 'mxn', 'zar'] as const;

function inferVaultDenominationCurrency(vault: Partial<VaultDenominationFields>): string | null {
	const candidates = [vault.denomination_slug, vault.denomination, vault.normalised_denomination]
		.map((value) => value?.trim().toLowerCase())
		.filter((value): value is string => Boolean(value));

	if (candidates.some((value) => value.includes('usd'))) return 'usd';

	for (const currency of nonUsdCurrencyCodes) {
		if (
			candidates.some(
				(value) =>
					value === currency ||
					value.startsWith(currency) ||
					value.endsWith(currency) ||
					value.includes(`${currency}-`) ||
					value.includes(`-${currency}`)
			)
		) {
			return currency;
		}
	}

	return null;
}

/**
 * Return the detected denomination currency for a vault, when rate metadata
 * provides one. USD-denominated vaults resolve to `usd`; non-USD pegs resolve
 * to currencies like `eur`, `gbp`, or `jpy`.
 */
export function getVaultDenominationCurrency(vault: VaultWithRate): string | null {
	return (
		vault.denomination_token_rate?.native_rate_currency?.toLowerCase() ??
		vault.denomination_token_rate?.source_currency?.toLowerCase() ??
		inferVaultDenominationCurrency(vault) ??
		null
	);
}

export function getStablecoinMetadataCurrency(metadata: StablecoinMetadata | undefined): string | null {
	const currency = metadata?.peg_rate_currency?.toLowerCase();
	if (!currency || currency === 'usd') return null;
	return currency;
}

function isFinitePositiveNumber(value: number | null | undefined): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function getCurrencyUsdRates(metadataIndex: StablecoinMetadata[]): Map<string, CurrencyUsdRate> {
	const rates = new Map<string, CurrencyUsdRate[]>();

	for (const metadata of metadataIndex) {
		const currency = getStablecoinMetadataCurrency(metadata);
		if (!currency || !isFinitePositiveNumber(metadata.usd_rate) || !isFinitePositiveNumber(metadata.peg_rate)) {
			continue;
		}

		rates.set(currency, [
			...(rates.get(currency) ?? []),
			{
				rate: metadata.usd_rate / metadata.peg_rate,
				fetchedAt: metadata.usd_rate_fetched_at ?? metadata.usd_rate_updated_at ?? null
			}
		]);
	}

	return new Map(
		[...rates.entries()].map(([currency, values]) => {
			const sorted = values.toSorted((a, b) => a.rate - b.rate);
			return [currency, sorted[Math.floor(sorted.length / 2)]];
		})
	);
}

export function buildVaultDenominationTokenRate(
	metadata: StablecoinMetadata | undefined,
	currency: string,
	currencyUsdRates: Map<string, CurrencyUsdRate>
): DenominationTokenRate | null {
	const currencyUsdRate = currencyUsdRates.get(currency);
	const usdRate = metadata?.usd_rate ?? currencyUsdRate?.rate ?? null;
	if (!isFinitePositiveNumber(usdRate)) return null;
	const usdRateFetchedAt =
		metadata?.usd_rate_fetched_at ?? metadata?.usd_rate_updated_at ?? currencyUsdRate?.fetchedAt ?? null;

	return {
		coingecko_id: metadata?.coingecko_id ?? null,
		source_currency: currency,
		usd_rate: usdRate,
		usd_rate_fetched_at: usdRateFetchedAt,
		usd_rate_source: metadata?.usd_rate ? 'stablecoin-metadata' : 'stablecoin-metadata-currency-fallback',
		native_rate: metadata?.peg_rate ?? null,
		native_rate_currency: currency,
		native_rate_fetched_at: metadata?.usd_rate_fetched_at ?? metadata?.usd_rate_updated_at ?? null,
		native_rate_source: metadata?.peg_rate ? 'stablecoin-metadata' : null,
		source_currency_usd_rate: currencyUsdRate?.rate ?? null,
		source_currency_usd_rate_fetched_at: currencyUsdRate?.fetchedAt ?? null,
		source_currency_usd_rate_source: currencyUsdRate ? 'stablecoin-metadata' : null
	};
}

export function withVaultDenominationTokenRate(
	vault: VaultInfo,
	metadata: StablecoinMetadata | undefined,
	currencyUsdRates: Map<string, CurrencyUsdRate>
): VaultInfo {
	if (isFinitePositiveNumber(vault.denomination_token_rate?.usd_rate)) return vault;

	const vaultCurrency = getVaultDenominationCurrency(vault);
	const metadataCurrency = getStablecoinMetadataCurrency(metadata);
	const currency = vaultCurrency ?? metadataCurrency;
	if (!currency || currency === 'usd') return vault;

	const denominationTokenRate = buildVaultDenominationTokenRate(metadata, currency, currencyUsdRates);
	if (!denominationTokenRate) return vault;

	return {
		...vault,
		denomination_token_rate: denominationTokenRate
	};
}

/**
 * Whether the vault denomination is explicitly known to be non-USD.
 *
 * Backend rate metadata is preferred. When the vault feed has no rate metadata,
 * common fiat denomination symbols are inferred conservatively so USD-branded
 * symbols such as USDC, USDT, USDe, FDUSD and USDG stay classified as USD.
 */
export function isNonUsdDenominatedVault(vault: VaultWithRate): boolean {
	const currency = getVaultDenominationCurrency(vault);
	return currency != null && currency !== 'usd';
}

/**
 * Return the vault denomination token USD conversion rate.
 *
 * Missing USD rates default to 1 only for USD-denominated or unknown-currency
 * vaults, because existing vault pages already treat their NAV as USD. Known
 * non-USD vaults return `null` when no exchange rate is available, avoiding an
 * unconverted denomination-token NAV being displayed as dollars.
 */
export function getVaultDenominationUsdRate(vault: VaultWithRate): number | null {
	const rate = vault.denomination_token_rate?.usd_rate;
	if (rate != null && Number.isFinite(rate) && rate > 0) return rate;

	const currency = getVaultDenominationCurrency(vault);
	return currency == null || currency === 'usd' ? 1 : null;
}

export function getVaultDenominationNativeRate(vault: VaultWithRate): number | null {
	const rate = vault.denomination_token_rate;
	if (rate?.native_rate != null && Number.isFinite(rate.native_rate) && rate.native_rate > 0) return rate.native_rate;

	const currency = getVaultDenominationCurrency(vault);
	if (currency === 'usd') return getVaultDenominationUsdRate(vault);

	if (
		rate?.usd_rate != null &&
		Number.isFinite(rate.usd_rate) &&
		rate.usd_rate > 0 &&
		rate.source_currency_usd_rate != null &&
		Number.isFinite(rate.source_currency_usd_rate) &&
		rate.source_currency_usd_rate > 0
	) {
		return rate.usd_rate / rate.source_currency_usd_rate;
	}

	return null;
}

export function getVaultTvlNative(vault: VaultWithRate, nav: number | null): number | null {
	if (nav == null) return null;
	const nativeRate = getVaultDenominationNativeRate(vault);
	return nativeRate == null ? null : nav * nativeRate;
}

/**
 * Current vault TVL converted from denomination token units to USD.
 */
export function getVaultCurrentTvlUsd(vault: VaultWithNavAndRate): number | null {
	if (vault.current_nav == null) return null;
	const usdRate = getVaultDenominationUsdRate(vault);
	return usdRate == null ? null : vault.current_nav * usdRate;
}

/**
 * Copy a vault with its current TVL expressed in USD.
 *
 * Aggregate helpers use `current_nav` as their TVL input. Call this before
 * calculating a cross-denomination total or TVL-weighted return.
 */
export function withVaultCurrentTvlUsd<T extends VaultWithNavAndRate>(vault: T): T {
	return { ...vault, current_nav: getVaultCurrentTvlUsd(vault) };
}

/**
 * Peak vault TVL converted from denomination token units to USD.
 */
export function getVaultPeakTvlUsd(vault: VaultWithPeakNavAndRate): number | null {
	if (vault.peak_nav == null) return null;
	const usdRate = getVaultDenominationUsdRate(vault);
	return usdRate == null ? null : vault.peak_nav * usdRate;
}

/**
 * Whether the current TVL is more than 95% below the vault's historical peak.
 */
export function isVaultTvlDownMoreThan95Percent(vault: Pick<VaultInfo, 'current_nav' | 'peak_nav'>): boolean {
	const { current_nav: currentNav, peak_nav: peakNav } = vault;

	return (
		currentNav != null &&
		peakNav != null &&
		Number.isFinite(currentNav) &&
		Number.isFinite(peakNav) &&
		currentNav >= 0 &&
		peakNav > 0 &&
		currentNav / peakNav < 0.05
	);
}

/**
 * Whether to show the historical TVL decline warning on a vault detail page.
 * The warning does not apply to GMX vaults.
 */
export function shouldShowVaultTvlDownMoreThan95PercentWarning(
	vault: Pick<VaultInfo, 'current_nav' | 'peak_nav' | 'protocol_slug'>
): boolean {
	return vault.protocol_slug !== 'gmx' && isVaultTvlDownMoreThan95Percent(vault);
}

const DEFAULT_DETAIL_RISK_FILTER = riskFilterOptions[1];

/**
 * Check if vault is included in vault group (protocol/chain/curator/stablecoin)
 * mini charts and headline stats: not blacklisted, meets the minimum TVL,
 * has an identified protocol and is within the default detail risk threshold
 * (unknown risk passes).
 *
 * Individual routes apply their own scope and any additional listing filters.
 */
export function isEligibleVaultGroupMiniChartVault(
	vault: Pick<VaultListingRow, 'risk_numeric' | 'risk' | 'current_nav' | 'protocol' | 'protocol_slug'>
) {
	if (isBlacklisted(vault)) return false;
	if (!meetsMinTvl(vault)) return false;
	if (isUnknownVaultProtocol(vault)) return false;

	if (vault.risk_numeric == null) return true;
	return (
		vault.risk_numeric >= DEFAULT_DETAIL_RISK_FILTER.minValue &&
		vault.risk_numeric <= DEFAULT_DETAIL_RISK_FILTER.maxValue
	);
}

/**
 * Return the formatted lockup value for a vault (in days, hours, minutes if needed)
 */
export function getFormattedLockup({ lockup: seconds }: Pick<VaultInfo, 'lockup'>): string {
	if (!isNumber(seconds)) return 'Unknown';

	const minutes = Math.floor(seconds / 60);
	const hours = seconds / 3600;
	const days = Math.floor(hours / 24);
	const remainderHours = Math.floor(hours % 24);

	const parts: string[] = [];

	if (days > 0) parts.push(`${days}d`);
	if (remainderHours > 0) parts.push(`${remainderHours}h`);
	if (parts.length === 0 && minutes > 0) parts.push(`${minutes}m`);
	if (parts.length === 0) return 'Instant';

	return parts.join(' ');
}

/**
 * Return a tooltip string describing only the vault's lockup period.
 *
 * This deliberately does not make a claim about whether deposits are currently available.
 */
export function getLockupDescription({ lockup }: Pick<VaultInfo, 'lockup'>): string {
	if (lockup == null) return 'This vault is unlikely to have any standard lockup mechanism.';
	if (lockup <= 0) return 'This vault should allow instant redemptions under normal conditions.';

	const hours = lockup / 3600;
	const days = Math.floor(hours / 24);
	const remainderHours = Math.floor(hours % 24);
	const minutes = Math.floor(lockup / 60);

	const parts: string[] = [];
	if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
	if (remainderHours > 0) parts.push(`${remainderHours} ${remainderHours === 1 ? 'hour' : 'hours'}`);
	if (parts.length === 0 && minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);

	return `Deposits have ${parts.join(', ')} lockup.`;
}

/**
 * Return a tooltip string for a vault that accepts public deposits under normal conditions.
 */
export function getLockupTooltip(vault: Pick<VaultInfo, 'lockup'>): string {
	return `This vault currently accepts deposits. ${getLockupDescription(vault)}`;
}

/**
 * Return the formatted fee mode for a vault
 */
export function getFormattedFeeMode({ fee_mode }: VaultInfo): string {
	if (fee_mode == null) return 'Unknown';
	return capitalize(fee_mode.replaceAll('_', ' '));
}

/** Return whether management or performance fees are embedded in the share price. */
export function hasInternalisedVaultFees(
	vault: Pick<VaultInfo, 'fee_internalised' | 'gross_fees' | 'net_fees'>
): boolean {
	return (
		vault.fee_internalised === true ||
		vault.gross_fees?.fee_mode?.startsWith('internalised') === true ||
		vault.net_fees?.fee_mode?.startsWith('internalised') === true
	);
}

/** Return whether the backend supplied the investor fee schedule used for net returns. */
export function hasNetVaultFeeInformation(vault: Pick<VaultInfo, 'net_fees'>): boolean {
	return vault.net_fees?.fee_mode != null;
}

/** Human-readable labels and descriptions for each fee mode */
const feeModeDetails: Record<FeeMode, { label: string; description: string }> = {
	internalised_skimming: {
		label: 'Internalised (performance fee taken from closed positions)',
		description: 'Fees are deducted from closed trades; net fees are reflected in the vault PnL and share price'
	},
	internalised_minting: {
		label: 'Internalised minting',
		description: 'Fees are collected by minting additional vault shares to the fee recipient'
	},
	externalised: {
		label: 'Externalised',
		description: 'Fees are charged separately at deposit or redemption'
	},
	feeless: {
		label: 'Feeless',
		description: 'No fees are charged'
	}
};

/**
 * Return a human-readable label for a fee mode value.
 *
 * @param mode - raw fee_mode string (e.g. `internalised_skimming`)
 */
export function getFeeModeLabel(mode: string | null | undefined): string {
	if (mode == null) return 'Unknown';
	return feeModeDetails[mode as FeeMode]?.label ?? capitalize(mode.replaceAll('_', ' '));
}

/**
 * Return a human-readable description for a fee mode value.
 *
 * @param mode - raw fee_mode string (e.g. `internalised_skimming`)
 */
export function getFeeModeDescription(mode: string | null | undefined): string {
	if (mode == null) return '';
	return feeModeDetails[mode as FeeMode]?.description ?? '';
}

/**
 * Maximum APY included in rankings and weighted averages (1000% = 10.0).
 * Higher reported returns are treated as outliers.
 */
export const MAX_APY_THRESHOLD = 10;

type TvlWeightedApyVault = Pick<VaultInfo, 'current_nav' | 'one_month_cagr_net' | 'one_month_cagr' | 'risk_numeric'> &
	Partial<Pick<VaultInfo, 'risk'>>;

interface TvlWeightedApyOptions {
	includeBlacklisted?: boolean;
	maxTvlUsd?: number;
}

/**
 * Calculate TVL-weighted average APY for an array of vaults.
 * Uses net returns when available, falls back to gross returns.
 * Excludes blacklisted vaults by default and vaults with APY > 1000%.
 */
export function calculateTvlWeightedApy(
	vaults: TvlWeightedApyVault[],
	options: TvlWeightedApyOptions = {}
): number | null {
	let weightedSum = 0;
	let tvlSum = 0;

	for (const vault of vaults) {
		if (!options.includeBlacklisted && isBlacklisted(vault)) continue;

		const tvl = vault.current_nav ?? 0;
		const apy = vault.one_month_cagr_net ?? vault.one_month_cagr;

		if (options.maxTvlUsd != null && tvl > options.maxTvlUsd) continue;

		if (Number.isFinite(tvl) && tvl > 0 && apy != null && apy <= MAX_APY_THRESHOLD) {
			weightedSum += tvl * apy;
			tvlSum += tvl;
		}
	}

	return tvlSum > 0 ? weightedSum / tvlSum : null;
}

/**
 * Calculate total TVL for an array of vaults
 */
export function calculateTotalTvl(
	vaults: Pick<VaultInfo, 'current_nav'>[],
	options: { maxTvlUsd?: number } = {}
): number {
	return vaults.reduce((sum, v) => {
		const tvl = v.current_nav ?? 0;
		if (!Number.isFinite(tvl)) return sum;
		if (options.maxTvlUsd != null && tvl > options.maxTvlUsd) return sum;
		return sum + tvl;
	}, 0);
}

/**
 * Compare two vaults by one or more numeric columns. Used with vaults.sort or .toSorted.
 *
 * @param keys - array of numeric VaultInfo properties
 * @maram defaultValue - fallback for null/undefined values (-Infinity to sort lowest, Infinity to sort highest)
 */
export function rankVaultsBy<V extends Record<string, unknown>>(keys: (keyof V)[], defaultValue = -Infinity) {
	return (a: V, b: V) => {
		for (const key of keys) {
			const aVal = a[key] as number | null;
			const bVal = b[key] as number | null;
			if (aVal === bVal) continue;
			return (aVal ?? defaultValue) - (bVal ?? defaultValue);
		}
		return 0;
	};
}

/** UTM query string appended to all outbound CORE3 links so CORE3 can attribute referral traffic. */
const CORE3_UTM = 'utm_source=tradingstrategy';

/** CORE3 project methodology page, tagged with the partner integration UTM params. */
export const CORE3_METHODOLOGY_URL =
	'https://core3.io/methodology/projects?utm_source=tradingstrategy&utm_medium=partner&utm_campaign=integration';

/**
 * Resolve the public CORE3 project profile URL for a rated protocol, e.g.
 * `https://core3.io/projects/sky?utm_source=tradingstrategy`.
 *
 * Built from the CORE3 `slug` rather than the upstream `link` field, which is
 * malformed (it concatenates the slug directly onto the origin without the
 * `/projects/` path, e.g. `https://core3.ioinverse-finance`). Returns
 * `undefined` when the slug is missing.
 */
export function getCore3ReportUrl(core3: Pick<Core3Protocol, 'slug'>): string | undefined {
	if (!core3.slug) return undefined;
	return `https://core3.io/projects/${core3.slug}?${CORE3_UTM}`;
}

/** Qualitative tone for a CORE3 letter grade, used for colour-coding. */
export type Core3RatingTone = 'excellent' | 'good' | 'fair' | 'poor' | 'unknown';

/**
 * Map a CORE3 letter grade to a qualitative tone for colour-coding.
 * Scale, best to worst: AAA, AA, A, BBB, BB, B, CCC, CC, C, DDD, DD, D.
 */
export function getCore3RatingTone(rating: string | null | undefined): Core3RatingTone {
	const r = rating?.toUpperCase() ?? '';
	if (r.startsWith('A')) return 'excellent';
	if (r.startsWith('B')) return 'good';
	if (r.startsWith('C')) return 'fair';
	if (r.startsWith('D')) return 'poor';
	return 'unknown';
}

/**
 * Map a CORE3 risk sub-score (0–100, lower is better) to the same qualitative
 * tone used for letter grades, so per-category meters share the grade colours.
 */
export function getCore3ScoreTone(score: number | null | undefined): Core3RatingTone {
	if (score == null) return 'unknown';
	if (score < 30) return 'excellent';
	if (score < 50) return 'good';
	if (score < 70) return 'fair';
	return 'poor';
}

/**
 * CORE3 risk categories in scorecard display order, each with its methodology
 * weight (the category's share of the aggregate Probability of Loss score).
 * Single source of truth for the scorecard and the methodology tooltip — the
 * tooltip derives its own weight-descending ordering from this list.
 */
export const CORE3_CATEGORIES = [
	{ key: 'security', label: 'Security', weight: 35 },
	{ key: 'financial', label: 'Financial', weight: 15 },
	{ key: 'operational', label: 'Operational', weight: 20 },
	{ key: 'reputational', label: 'Reputational', weight: 10 },
	{ key: 'regulatory', label: 'Regulatory', weight: 5 }
] as const;

export type Core3CategoryKey = (typeof CORE3_CATEGORIES)[number]['key'];

/** A single resolved CORE3 category score for display. */
export type Core3CategoryScore = {
	key: Core3CategoryKey;
	label: string;
	/** Risk sub-score, 0–100 (lower is better) */
	score: number;
	/** Qualitative tone for colour-coding the score meter */
	tone: Core3RatingTone;
};

/**
 * Flatten a protocol's `pol_categories` into an ordered, display-ready list,
 * dropping categories with no score. Returns an empty array when the protocol
 * has no per-category breakdown (e.g. the compact per-vault CORE3 fallback).
 */
export function getCore3CategoryScores(core3: Pick<Core3Protocol, 'pol_categories'>): Core3CategoryScore[] {
	const categories = core3.pol_categories;
	if (!categories) return [];

	return CORE3_CATEGORIES.flatMap(({ key, label }) => {
		const score = categories[key];
		if (score == null) return [];
		return [{ key, label, score, tone: getCore3ScoreTone(score) }];
	});
}

/**
 * Resolve the CORE3 ranking (leaderboard) URL that a protocol's CORE3 rank
 * refers to. CORE3 splits its ranking into projects and exchanges, so we pick
 * the list matching the protocol's CORE3 category.
 */
export function getCore3RankingUrl(core3: Pick<Core3Protocol, 'category'>): string {
	const isExchange = /exchange/i.test(core3.category?.name ?? '');
	return `https://core3.io/ratings/${isExchange ? 'exchanges' : 'projects'}?${CORE3_UTM}`;
}

/**
 * Resolve the headline CORE3 rating fields for a vault.
 *
 * Prefer the full protocol record because it contains the canonical CORE3 slug
 * and contextual metadata. Fall back to the compact per-vault `core3` block
 * emitted by newer vault data exports.
 */
export function getCore3PolForVault(
	vault: Pick<VaultInfo, 'core3' | 'protocol_slug'>,
	core3Protocols: Record<string, Core3Protocol>
): Core3Pol | null {
	const protocolPol = core3Protocols[vault.protocol_slug]?.pol;
	if (protocolPol) return protocolPol;

	const vaultCore3 = vault.core3;
	if (!vaultCore3) return null;

	const hasRating = vaultCore3.risk_rating_label != null;
	const hasScore = vaultCore3.risk_score != null;
	const hasConfidence = vaultCore3.confidence != null;
	if (!hasRating && !hasScore && !hasConfidence) return null;

	return {
		score: vaultCore3.risk_score ?? null,
		rating: vaultCore3.risk_rating_label ?? null,
		confidence: vaultCore3.confidence ?? null
	};
}

/**
 * Resolve a full-enough CORE3 protocol record for display components.
 *
 * If the top-level `core3_protocols` map has the protocol, return it. Otherwise
 * adapt the compact per-vault CORE3 summary into the subset used by the UI.
 */
export function getCore3ProtocolForVault(
	vault: Pick<VaultInfo, 'core3' | 'protocol' | 'protocol_slug'>,
	core3Protocols: Record<string, Core3Protocol>
): Core3Protocol | null {
	const protocolRecord = core3Protocols[vault.protocol_slug];
	if (protocolRecord?.pol) return protocolRecord;

	const pol = getCore3PolForVault(vault, core3Protocols);
	if (!pol) return null;

	return {
		slug: '',
		name: getProtocolDisplayName(vault.protocol, vault.protocol_slug),
		rank: vault.core3?.core3_ranking ?? null,
		pol,
		data_coverage: { percentage: vault.core3?.data_coverage ?? null },
		market_cap:
			vault.core3?.market_cap != null
				? {
						in_usd: String(vault.core3.market_cap)
					}
				: undefined
	};
}

/**
 * Get URL for vault price chart sparkline
 */
export function getVaultSparklineUrl(vault: Pick<VaultInfo, 'id'>, type: 'svg' | 'png' = 'svg') {
	if (vaultSparklinesUrl) {
		return `${vaultSparklinesUrl}/sparkline-90d-${vault.id}.${type}`;
	}
}
