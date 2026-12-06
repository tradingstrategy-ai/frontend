/**
 * Third-party risk-rating providers displayed in vault listings.
 *
 * Each provider declares its safest-first score direction so the listing can
 * default to the safest rated vaults.
 */
export const riskRatingProviders = {
	core3: {
		name: 'CORE3',
		pageTitle: 'CORE3 risk ratings for DeFi vaults',
		website: 'https://core3.io/?utm_source=tradingstrategy',
		logoUrl: 'https://core3.io/images/fav-icon-32.png',
		logoAlt: 'CORE3 logo',
		defaultDirection: 'asc' as const
	}
} as const;

export type RiskRatingProvider = keyof typeof riskRatingProviders;
