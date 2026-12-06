/**
 * Filter and summarise vaults covered by a third-party risk-rating provider.
 */
import type { TopVaults, VaultInfo } from './schemas';
import {
	calculateTotalTvl,
	calculateTvlWeightedApy,
	getCore3PolForVault,
	getCore3RatingTone,
	getVaultCurrentTvlUsd,
	isBlacklisted
} from './helpers';
import type { Core3RatingTone } from './helpers';

export type RiskRatingStatistics = {
	totalTvl: number;
	vaultCount: number;
	blockchainCount: number;
	averageMonthlyReturn: number | null;
};

/** One CORE3 rating grade used to visualise rated TVL. */
export type RiskRatingTvlBand = {
	slug: string;
	label: string;
	name: string;
	tvl: number;
	avgApy: number | null;
	tone?: Core3RatingTone;
};

const CORE3_RATING_ORDER = ['AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'CCC', 'CC', 'C', 'DDD', 'DD', 'D'];

/** Return all non-blacklisted vaults with a CORE3 protocol rating. */
export function getRiskRatedVaults(topVaults: TopVaults): VaultInfo[] {
	return topVaults.vaults.filter((vault) => {
		if (isBlacklisted(vault)) return false;
		const core3 = getCore3PolForVault(vault, topVaults.core3_protocols);
		return core3?.score != null && core3.rating != null;
	});
}

/** Calculate USD TVL, coverage, and TVL-weighted one-month return for rated vaults. */
export function getRiskRatingStatistics(vaults: VaultInfo[]): RiskRatingStatistics {
	const vaultsWithUsdTvl = vaults.map((vault) => ({ ...vault, current_nav: getVaultCurrentTvlUsd(vault) }));

	return {
		totalTvl: calculateTotalTvl(vaultsWithUsdTvl),
		vaultCount: vaults.length,
		blockchainCount: new Set(vaults.map((vault) => vault.chain_id)).size,
		averageMonthlyReturn: calculateTvlWeightedApy(vaultsWithUsdTvl)
	};
}

function getCore3RatingDescription(tone: Core3RatingTone): string {
	if (tone === 'excellent') return 'lowest risk';
	if (tone === 'good') return 'lower risk';
	if (tone === 'fair') return 'higher risk';
	if (tone === 'poor') return 'highest risk';

	return 'risk rating';
}

/**
 * Group CORE3-rated vault TVL by its published letter grades, safest first.
 *
 * @param topVaults - Complete vault payload, including CORE3 protocol scores.
 */
export function getRiskRatingTvlBands(topVaults: TopVaults): RiskRatingTvlBand[] {
	const vaultsByRating = new Map<string, VaultInfo[]>();

	for (const vault of getRiskRatedVaults(topVaults)) {
		const rating = getCore3PolForVault(vault, topVaults.core3_protocols)?.rating?.toUpperCase();
		if (!rating) continue;

		const ratedVaults = vaultsByRating.get(rating) ?? [];
		ratedVaults.push(vault);
		vaultsByRating.set(rating, ratedVaults);
	}

	return Array.from(vaultsByRating.entries())
		.toSorted(([leftRating], [rightRating]) => {
			const leftIndex = CORE3_RATING_ORDER.indexOf(leftRating);
			const rightIndex = CORE3_RATING_ORDER.indexOf(rightRating);
			return (
				(leftIndex < 0 ? Infinity : leftIndex) - (rightIndex < 0 ? Infinity : rightIndex) ||
				leftRating.localeCompare(rightRating)
			);
		})
		.map(([rating, vaults]) => {
			const tone = getCore3RatingTone(rating);
			const vaultsWithUsdTvl = vaults.map((vault) => ({ ...vault, current_nav: getVaultCurrentTvlUsd(vault) }));

			return {
				slug: `core3-${rating.toLowerCase()}`,
				label: rating,
				name: `${rating} · ${getCore3RatingDescription(tone)}`,
				tvl: calculateTotalTvl(vaultsWithUsdTvl),
				avgApy: calculateTvlWeightedApy(vaultsWithUsdTvl),
				tone
			};
		});
}
