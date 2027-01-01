import { makeSolanaVaultAddress } from '$lib/helpers/solana';
import type { VaultInfo } from '$lib/top-vaults/schemas';
import { type TestVaultProps, createTestVault } from '$lib/top-vaults/test-utils';
import { defineMock } from 'vite-plugin-mock-dev-server';

function generateMockVaults(prefix: string, count: number, props: TestVaultProps = {}): VaultInfo[] {
	const vaults: VaultInfo[] = [];
	const chains = ['ethereum', 'polygon', 'arbitrum', 'base', 'avalanche'];
	const protocols = ['Yearn', 'Aave', 'Compound', 'Morpho', 'Gearbox', 'Sommelier'];
	const denominations = ['USDC', 'USDT', 'DAI'];
	const risks = ['Negligible', 'Minimal', 'Low', 'High', 'Severe', 'Dangerous'] as const;

	for (let i = 0; i < count; i++) {
		vaults.push(
			createTestVault(`${prefix} ${String(i).padStart(3, '0')}`, {
				chain: chains[i % chains.length],
				protocol: protocols[i % protocols.length],
				denomination: denominations[i % denominations.length],
				risk: risks[i % risks.length],
				...props
			})
		);
	}

	return vaults;
}

function core3Rating(score: number, label: string): Pick<TestVaultProps, 'core3'> {
	return {
		core3: {
			risk_score: score,
			risk_rating_label: label,
			confidence: 'High'
		}
	};
}

function createPeriodResult(
	period: '6m' | '1y',
	returnsNet: number,
	returnsGross: number,
	cagrNet: number,
	cagrGross: number
) {
	const startAt = period === '6m' ? '2025-07-01T00:00:00+00:00' : '2025-01-01T00:00:00+00:00';

	return {
		period,
		error_reason: null,
		period_start_at: startAt,
		period_end_at: '2026-01-01T00:00:00+00:00',
		share_price_start: 1.0,
		share_price_end: 1 + returnsNet,
		raw_samples: period === '6m' ? 4320 : 8760,
		samples_start_at: startAt,
		samples_end_at: '2026-01-01T00:00:00+00:00',
		daily_samples: period === '6m' ? 180 : 365,
		returns_gross: returnsGross,
		returns_net: returnsNet,
		cagr_gross: cagrGross,
		cagr_net: cagrNet,
		volatility: 0.12,
		sharpe: 1.3,
		max_drawdown: -0.04,
		tvl_start: 450_000,
		tvl_end: 600_000,
		tvl_low: 400_000,
		tvl_high: 650_000,
		ranking_overall: 1,
		ranking_chain: 1,
		ranking_protocol: 1
	};
}

const belowTvl = generateMockVaults('Below TVL', 50, {
	get current_nav() {
		return Math.random() * 50_000;
	},
	get peak_nav() {
		return Math.random() * 80_000 + 10_000;
	},
	get three_months_returns() {
		return (Math.random() - 0.3) * 0.4;
	},
	get three_months_cagr() {
		return (Math.random() - 0.2) * 0.6;
	}
});

const aboveTvl = generateMockVaults('Above TVL', 246, {
	get current_nav() {
		return Math.random() * 1_000_000 + 50_000;
	},
	get peak_nav() {
		return Math.random() * 1_500_000 + 50_000;
	},
	one_month_returns: 0.05,
	get one_month_cagr() {
		return Math.random() * 0.5 + 0.02;
	},
	get three_months_returns() {
		return (Math.random() - 0.2) * 0.5;
	},
	get three_months_cagr() {
		return (Math.random() - 0.1) * 0.8;
	}
});

// Keep one High-risk row at or above every chain-specific TVL override so the
// narrower-risk reveal test does not depend on its generated TVL.
aboveTvl[9].current_nav = 1_000_000;
aboveTvl[9].peak_nav = 1_000_000;

// Keep these below the normal $10k threshold so existing vault-index fixtures
// retain their counts. The continuation test opts into TVL "Any".
const continuationVaults = generateMockVaults('Continuation vault', 500, {
	protocol: 'Continuation test protocol',
	current_nav: 1_000,
	peak_nav: 1_000,
	one_month_cagr: 0.05,
	three_months_cagr: 0.08
});

// These rows exercise headline statistics for server-paginated listings.
// Keep them below the normal $50k threshold so they do not affect other vault
// index fixtures. The regression test opts into TVL "Any".
const summaryRegressionHighReturnVaults = generateMockVaults('Summary regression high return vault', 150, {
	protocol: '<Summary regression protocol>',
	current_nav: 1_000,
	peak_nav: 1_000,
	one_month_cagr: 1
});

const summaryRegressionAnchorVault = createTestVault('Summary regression large low return vault', {
	protocol: '<Summary regression protocol>',
	current_nav: 49_000,
	peak_nav: 49_000,
	one_month_cagr: 0.05
});

const returnLeaders = [
	createTestVault('Return leader alpha', {
		chain: 'ethereum',
		protocol: 'Yearn',
		curator_slug: 'steakhouse-financial',
		curator_name: 'Steakhouse Financial',
		protocol_curator: false,
		current_nav: 800_000,
		peak_nav: 900_000,
		one_month_returns: 0.04,
		one_month_cagr: 0.32,
		three_months_returns: 0.1,
		three_months_cagr: 0.24,
		three_months_volatility: 0.04,
		cagr: 0.22,
		lifetime_return: 0.35,
		period_results: [createPeriodResult('6m', 0.16, 0.18, 0.42, 0.45), createPeriodResult('1y', 0.28, 0.3, 0.28, 0.3)]
	}),
	createTestVault('Return leader beta', {
		chain: 'arbitrum',
		protocol: 'Morpho',
		curator_slug: 'gauntlet',
		curator_name: 'Gauntlet',
		protocol_curator: false,
		current_nav: 780_000,
		peak_nav: 850_000,
		one_month_returns: 0.035,
		one_month_cagr: 0.26,
		three_months_returns: 0.085,
		three_months_cagr: 0.21,
		three_months_volatility: 0.1,
		cagr: 0.19,
		lifetime_return: 0.31,
		period_results: [createPeriodResult('6m', 0.12, 0.14, 0.31, 0.34), createPeriodResult('1y', 0.2, 0.22, 0.2, 0.22)]
	}),
	createTestVault('Return leader gamma', {
		chain: 'base',
		protocol: 'Compound',
		curator_slug: 're7-labs',
		curator_name: 'RE7 Labs',
		protocol_curator: false,
		current_nav: 760_000,
		peak_nav: 830_000,
		one_month_returns: 0.03,
		one_month_cagr: 0.22,
		three_months_returns: 0.07,
		three_months_cagr: 0.18,
		three_months_volatility: 0.2,
		cagr: 0.16,
		lifetime_return: 0.27,
		period_results: [createPeriodResult('6m', 0.08, 0.1, 0.22, 0.25), createPeriodResult('1y', 0.14, 0.16, 0.14, 0.16)]
	})
];

const limitedCoverageVault = createTestVault('Limited coverage vault', {
	chain: 'ethereum',
	protocol: 'Yearn',
	current_nav: 720_000,
	peak_nav: 760_000,
	one_month_returns: 0.02,
	one_month_cagr: 0.18,
	three_months_returns: 0.05,
	three_months_cagr: 0.2,
	three_months_start: '2025-11-15T00:00:00+00:00',
	three_months_end: '2026-01-01T00:00:00+00:00',
	three_months_samples: 45,
	cagr: 0.17,
	lifetime_return: 0.24,
	period_results: [
		{
			period: '3m',
			error_reason: null,
			period_start_at: '2025-11-15T00:00:00+00:00',
			period_end_at: '2026-01-01T00:00:00+00:00',
			share_price_start: 0.98,
			share_price_end: 1.03,
			raw_samples: 1080,
			samples_start_at: '2025-11-15T00:00:00+00:00',
			samples_end_at: '2026-01-01T00:00:00+00:00',
			daily_samples: 45,
			returns_gross: 0.06,
			returns_net: 0.05,
			cagr_gross: 0.23,
			cagr_net: 0.2,
			volatility: 0.12,
			sharpe: 1.2,
			max_drawdown: -0.04,
			tvl_start: 680_000,
			tvl_end: 720_000,
			tvl_low: 660_000,
			tvl_high: 760_000,
			ranking_overall: 12,
			ranking_chain: 4,
			ranking_protocol: 2
		},
		{
			period: '6m',
			error_reason: null,
			period_start_at: '2025-09-01T00:00:00+00:00',
			period_end_at: '2026-01-01T00:00:00+00:00',
			share_price_start: 0.93,
			share_price_end: 1.08,
			raw_samples: 2880,
			samples_start_at: '2025-09-01T00:00:00+00:00',
			samples_end_at: '2026-01-01T00:00:00+00:00',
			daily_samples: 120,
			returns_gross: 0.17,
			returns_net: 0.15,
			cagr_gross: 0.34,
			cagr_net: 0.3,
			volatility: 0.14,
			sharpe: 1.4,
			max_drawdown: -0.05,
			tvl_start: 610_000,
			tvl_end: 720_000,
			tvl_low: 590_000,
			tvl_high: 760_000,
			ranking_overall: 9,
			ranking_chain: 3,
			ranking_protocol: 2
		},
		{
			period: '1y',
			error_reason: null,
			period_start_at: '2025-05-01T00:00:00+00:00',
			period_end_at: '2026-01-01T00:00:00+00:00',
			share_price_start: 0.89,
			share_price_end: 1.08,
			raw_samples: 5760,
			samples_start_at: '2025-05-01T00:00:00+00:00',
			samples_end_at: '2026-01-01T00:00:00+00:00',
			daily_samples: 240,
			returns_gross: 0.21,
			returns_net: 0.19,
			cagr_gross: 0.21,
			cagr_net: 0.19,
			volatility: 0.15,
			sharpe: 1.3,
			max_drawdown: -0.07,
			tvl_start: 540_000,
			tvl_end: 720_000,
			tvl_low: 500_000,
			tvl_high: 760_000,
			ranking_overall: 11,
			ranking_chain: 4,
			ranking_protocol: 2
		}
	]
});

const apexVaults = [
	createTestVault('ApeX high TVL vault', {
		address: '0x1000000000000000000000000000000000000001',
		chain: 'apex',
		protocol: 'ApeX',
		current_nav: 9_000,
		peak_nav: 10_000,
		one_month_cagr: 0.01,
		three_months_cagr: 0.01
	}),
	createTestVault('ApeX high return vault', {
		address: '0x1000000000000000000000000000000000000002',
		chain: 'apex',
		protocol: 'ApeX',
		current_nav: 1_000,
		peak_nav: 1_500,
		one_month_cagr: 0.5,
		three_months_cagr: 0.5
	})
];

const apexPaginationVaults = Array.from({ length: 128 }, (_, index) =>
	createTestVault(`ApeX pagination vault ${String(index).padStart(3, '0')}`, {
		address: `0x3${index.toString(16).padStart(39, '0')}`,
		chain: 'apex',
		protocol: 'ApeX',
		current_nav: 8_000 - index,
		peak_nav: 8_500 - index,
		one_month_cagr: 0.01,
		three_months_cagr: 0.01
	})
);

const gmxPool = createTestVault('GM ETH [WETH-USDC]', {
	address: '0x2000000000000000000000000000000000000001',
	chain: 'arbitrum',
	protocol: 'GMX',
	current_nav: 750_000,
	peak_nav: 900_000,
	one_month_cagr: 0.08,
	three_months_cagr: 0.12,
	features: ['amm_pool_like', 'gmx_gm'],
	description: 'A GMX liquidity pool with direct exposure to its underlying assets.',
	strategy_tags: ['directional_trading']
});

// Named vault for YAML strategy integration tests
const yamlStrategyVault = createTestVault('Trading Strategy ICHIv3 LS 2', {
	address: '0x1234567890abcdef1234567890abcdef12345678',
	chain: 'ethereum',
	current_nav: 500_000,
	peak_nav: 600_000,
	one_month_returns: 0.03,
	one_month_cagr: 0.42,
	three_months_returns: 0.08,
	three_months_cagr: 0.35,
	three_months_sharpe: 1.5,
	cagr_net: 0.28,
	lifetime_return_net: 0.15,
	strategy_tags: ['algorithmic_trading', 'yield_optimisation'],
	period_results: [
		{
			period: '1m',
			error_reason: null,
			period_start_at: '2025-12-01T00:00:00',
			period_end_at: '2026-01-01T00:00:00',
			share_price_start: 1.0,
			share_price_end: 1.03,
			raw_samples: 720,
			samples_start_at: '2025-12-01T00:00:00',
			samples_end_at: '2026-01-01T00:00:00',
			daily_samples: 30,
			returns_gross: 0.035,
			returns_net: 0.03,
			cagr_gross: 0.52,
			cagr_net: 0.42,
			volatility: 0.15,
			sharpe: 2.1,
			max_drawdown: -0.05,
			tvl_start: 480_000,
			tvl_end: 500_000,
			tvl_low: 460_000,
			tvl_high: 520_000,
			ranking_overall: 5,
			ranking_chain: 2,
			ranking_protocol: 1
		},
		{
			period: '3m',
			error_reason: null,
			period_start_at: '2025-10-01T00:00:00',
			period_end_at: '2026-01-01T00:00:00',
			share_price_start: 0.95,
			share_price_end: 1.03,
			raw_samples: 2160,
			samples_start_at: '2025-10-01T00:00:00',
			samples_end_at: '2026-01-01T00:00:00',
			daily_samples: 90,
			returns_gross: 0.09,
			returns_net: 0.08,
			cagr_gross: 0.4,
			cagr_net: 0.35,
			volatility: 0.18,
			sharpe: 1.5,
			max_drawdown: -0.08,
			tvl_start: 400_000,
			tvl_end: 500_000,
			tvl_low: 380_000,
			tvl_high: 520_000,
			ranking_overall: 8,
			ranking_chain: 3,
			ranking_protocol: 1
		}
	]
});

const morphoFlaggedBlacklistedVault = createTestVault('Morpho flagged blacklisted vault', {
	address: '0xc3415c9231dad88f8146107372143f6dae042967',
	chain: 'arbitrum',
	protocol: 'Morpho',
	link: 'https://app.euler.finance/earn/0xc3415c9231dad88f8146107372143f6dae042967?network=arbitrum',
	current_nav: 20_000,
	peak_nav: 30_000,
	risk: 'Blacklisted',
	flags: ['morpho_issues'],
	notes: 'Morpho has flagged this vault with the following issues: bad_debt_unrealized, short_timelock',
	other_data: {
		morpho_vault_flags: ['not_whitelisted', 'short_timelock'],
		morpho_market_flags: ['bad_debt_unrealized', 'not_whitelisted']
	},
	period_results: [
		{
			period: '1M',
			error_reason: null,
			period_start_at: '2025-12-01T00:00:00',
			period_end_at: '2026-01-01T00:00:00',
			share_price_start: 1,
			share_price_end: 1.01,
			raw_samples: 720,
			samples_start_at: '2025-12-01T00:00:00',
			samples_end_at: '2026-01-01T00:00:00',
			daily_samples: 30,
			returns_gross: 0.01,
			returns_net: 0.01,
			cagr_gross: 0.12,
			cagr_net: 0.12,
			volatility: 0.1,
			sharpe: 1,
			max_drawdown: -0.01,
			tvl_start: 18_000,
			tvl_end: 20_000,
			tvl_low: 18_000,
			tvl_high: 20_000,
			ranking_overall: null,
			ranking_chain: null,
			ranking_protocol: null
		}
	]
});

const abnormalTvlBlacklistedVault = createTestVault('Abnormal TVL blacklisted vault', {
	chain: 'arbitrum',
	protocol: '<protocol not yet identified>',
	current_nav: 2_000_000_000,
	peak_nav: 2_000_000_000,
	risk: 'Blacklisted',
	flags: ['abnormal_tvl'],
	notes:
		'The TVL on this vault is **abnormal**. See the [TVL review](https://example.com/tvl-review).\n\nDo not rely on the reported TVL.',
	...core3Rating(99, 'D')
});

const closedVaultPeriodResult = {
	period: '1M',
	error_reason: null,
	period_start_at: '2025-12-01T00:00:00',
	period_end_at: '2026-01-01T00:00:00',
	share_price_start: 1,
	share_price_end: 1.01,
	raw_samples: 720,
	samples_start_at: '2025-12-01T00:00:00',
	samples_end_at: '2026-01-01T00:00:00',
	daily_samples: 30,
	returns_gross: 0.01,
	returns_net: 0.01,
	cagr_gross: 0.12,
	cagr_net: 0.12,
	volatility: 0.1,
	sharpe: 1,
	max_drawdown: -0.01,
	tvl_start: 18_000,
	tvl_end: 20_000,
	tvl_low: 18_000,
	tvl_high: 20_000,
	ranking_overall: 100,
	ranking_chain: 20,
	ranking_protocol: 10
} satisfies VaultInfo['period_results'][number];

const depositDisabledVault = createTestVault('Deposit disabled vault', {
	chain: 'base',
	current_nav: 20_000,
	flags: ['tokenised_fund'],
	deposit_closed_reason: 'Deposits paused',
	period_results: [closedVaultPeriodResult]
});

const cappedVault = createTestVault('Deposit cap reached vault', {
	chain: 'base',
	current_nav: 20_000,
	deposit_closed_reason: 'Max deposit cap reached (maxDeposit=0)',
	period_results: [closedVaultPeriodResult]
});

const redemptionDisabledVault = createTestVault('Withdrawal disabled vault', {
	chain: 'base',
	current_nav: 20_000,
	redemption_closed_reason: 'Withdrawals paused',
	period_results: [closedVaultPeriodResult]
});

const depositAndRedemptionDisabledVault = createTestVault('Deposit and withdrawal disabled vault', {
	chain: 'base',
	current_nav: 20_000,
	deposit_closed_reason: 'Deposits paused',
	redemption_closed_reason: 'Withdrawals paused',
	period_results: [closedVaultPeriodResult]
});

const cappedAndRedemptionDisabledVault = createTestVault('Capped and withdrawal disabled vault', {
	chain: 'base',
	current_nav: 20_000,
	deposit_closed_reason: 'Max deposit cap reached (maxDeposit=0)',
	redemption_closed_reason: 'Withdrawals paused',
	period_results: [closedVaultPeriodResult]
});

const lagoonClosedVault = createTestVault('Lagoon closed vault', {
	protocol: 'Lagoon',
	current_nav: 1_000,
	flags: ['deposits_closed'],
	deposit_closed_reason: 'Max deposit cap reached (maxDeposit=0)',
	redemption_closed_reason: 'Withdrawals are temporarily restricted'
});

const lagoonPausedVault = createTestVault('Lagoon paused vault', {
	protocol: 'Lagoon Finance',
	current_nav: 1_000,
	flags: ['unlisted'],
	redemption_closed_reason: 'Withdrawals resume in the next epoch',
	notes: 'Manual note from the vault dataset.',
	other_data: {
		morpho_vault_flags: [],
		morpho_market_flags: [],
		vault_display_flags: [
			{ source: 'lagoon', severity: 'red', type: 'paused' },
			{ source: 'lagoon', severity: 'yellow', type: 'unlisted' }
		]
	}
});

const privateVault = createTestVault('Private vault', {
	chain: 'base',
	current_nav: 20_000,
	whitelist: { status: 'whitelisted', notes: 'Whitelist checks are handled by the vault' }
});

const privateTokenisedFund = createTestVault('Private tokenised fund', {
	chain: 'base',
	current_nav: 20_000,
	flags: ['tokenised_fund'],
	whitelist: { status: 'whitelisted', notes: null }
});

// Its low TVL keeps the normal listing fixtures stable. Provider-rating pages
// intentionally include rated vaults at every TVL level.
const providerRatedVault = createTestVault('Provider rated vault', {
	chain: 'arbitrum',
	protocol: 'Provider ratings',
	current_nav: 5_000,
	peak_nav: 6_000,
	risk: 'Low',
	...core3Rating(12, 'AA')
});

const providerRatedUnknownVault = createTestVault('Provider rated unknown protocol vault', {
	chain: 'arbitrum',
	protocol: '<Unknown>',
	current_nav: 4_000,
	peak_nav: 5_000,
	risk: 'Low',
	...core3Rating(20, 'A')
});

const providerRatedAmmVault = createTestVault('Provider rated AMM vault', {
	chain: 'arbitrum',
	protocol: 'Provider ratings',
	current_nav: 3_000,
	peak_nav: 4_000,
	risk: 'Low',
	features: ['amm_pool_like'],
	...core3Rating(30, 'BBB')
});

// Real Parquet-backed vault IDs used by the historical TVL by chain endpoint tests.
// These IDs need to match the local Parquet dataset so blacklist filtering can be
// exercised against real server-side aggregation.
const parquetMatchedVaults = [
	createTestVault('Hyperliquidity Provider (HLP)', {
		address: '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303',
		chain: 'hyperliquid',
		chain_id: 9999,
		protocol: 'Hyperliquid',
		current_nav: 350_000_000,
		peak_nav: 400_000_000,
		stablecoinish: false
	}),
	createTestVault('Spark USDC Vault', {
		address: '0xbc65ad17c5c0a2a4d159fa5a503f4992c7b545fe',
		chain: 'ethereum',
		protocol: 'Spark',
		current_nav: 100_000_000,
		peak_nav: 120_000_000
	}),
	createTestVault('Savings infiniFi USD', {
		address: '0x36585e7ae4b8a422135618a2c113b8b516067e7a',
		chain: 'arbitrum',
		protocol: 'Trading Strategy',
		current_nav: 3_200_000,
		peak_nav: 3_800_000,
		one_month_cagr: 0.16,
		three_months_cagr: 0.18
	}),
	createTestVault('Savings USDS', {
		address: '0xa3931d71877c0e7a3148cb7eb4463524fec27fbd',
		chain: 'ethereum',
		protocol: 'Trading Strategy',
		curator_slug: 'trading-strategy',
		curator_name: 'Trading Strategy',
		current_nav: 2_400_000,
		peak_nav: 2_700_000,
		one_month_cagr: 0.09,
		three_months_cagr: 0.11,
		net_fees: {
			fee_mode: 'feeless',
			management: null,
			performance: null,
			deposit: null,
			withdraw: null
		}
	}),
	createTestVault('The Kingfisher Vault', {
		address: '0xd4d607239dcbdb5cc3a301266433810bb63c63bf',
		chain: 'robinhood',
		chain_id: 4663,
		protocol: 'T3tris',
		current_nav: 210_000,
		peak_nav: 220_000,
		fee_internalised: true,
		gross_fees: {
			fee_mode: 'internalised_minting',
			management: 0,
			performance: 0.3,
			deposit: 0.01,
			withdraw: 0
		},
		net_fees: {
			fee_mode: 'internalised_minting',
			management: 0,
			performance: 0,
			deposit: 0.01,
			withdraw: 0
		}
	}),
	createTestVault('Gami USDC', {
		address: '0xdae854d0896ad2fee335689a3f7b4a95fd1a3e46',
		chain: 'ethereum',
		protocol: 'Lagoon Finance',
		current_nav: 9_300_000,
		peak_nav: 10_000_000,
		net_fees: {
			fee_mode: 'externalised',
			management: 0,
			performance: 0.2,
			deposit: 0,
			withdraw: 0
		}
	}),
	createTestVault('Peapods Interest Bearing USDC - 42', {
		address: '0x4b5c90dc6bc08a10a24487726e614e9d148362e1',
		chain: 'base',
		protocol: 'Trading Strategy',
		current_nav: 1_900_000,
		peak_nav: 2_100_000,
		one_month_cagr: 0.13,
		three_months_cagr: 0.15
	}),
	createTestVault('atvPTmax', {
		address: '0xd24e4a98b5fd90ff21a9cc5e2c1254de8084cd81',
		chain: 'ethereum',
		protocol: 'Trading Strategy',
		current_nav: 8_000_000,
		peak_nav: 9_500_000,
		one_month_cagr: 0.2,
		three_months_cagr: 0.22,
		risk: 'Blacklisted'
	})
];

// Curator metadata for the by-curator pages; keyed by slug and referenced
// from the curated returnLeaders vaults above.
const curators = {
	'trading-strategy': {
		slug: 'trading-strategy',
		name: 'Trading Strategy',
		website: null,
		twitter: null,
		linkedin: null,
		rss: null,
		protocol_curator: false,
		canonical_feeder_id: null,
		logos: { generic: '/brand-mark-100x100.png', dark: null, light: null },
		recent_posts: []
	},
	'steakhouse-financial': {
		slug: 'steakhouse-financial',
		name: 'Steakhouse Financial',
		short_description: 'Steakhouse Financial curates on-chain credit markets.',
		website: 'https://example.com/steakhouse',
		twitter: 'https://x.com/steakhouse',
		linkedin: null,
		rss: null,
		protocol_curator: false,
		canonical_feeder_id: null,
		logos: {
			generic: 'http://localhost:4173/api/curators/steakhouse-financial/light.png',
			dark: null,
			light: null
		},
		recent_posts: [
			{
				title: 'Latest market update',
				snippet: 'A summary of recent curation activity.',
				link: 'https://example.com/steakhouse/post-1',
				source_type: 'rss',
				published_at: '2026-01-05T00:00:00'
			}
		]
	},
	gauntlet: {
		slug: 'gauntlet',
		name: 'Gauntlet',
		website: 'https://example.com/gauntlet',
		twitter: null,
		linkedin: 'https://example.com/gauntlet/linkedin',
		rss: null,
		protocol_curator: false,
		canonical_feeder_id: null,
		logos: { generic: null, dark: null, light: null },
		recent_posts: []
	},
	're7-labs': {
		slug: 're7-labs',
		name: 'RE7 Labs',
		website: null,
		twitter: null,
		linkedin: null,
		rss: null,
		protocol_curator: false,
		canonical_feeder_id: null,
		logos: { generic: null, dark: null, light: null },
		recent_posts: []
	}
};

const categories = {
	amm_market_making: {
		label: 'AMM market making',
		description: 'Strategies that provide liquidity to automated market makers.',
		vault_count: 0,
		tvl_usd: 0,
		one_month_apy: null
	},
	algorithmic_trading: {
		label: 'Algorithmic trading',
		description:
			'Systematic strategies that use algorithmic signals to trade [DeFi markets](https://example.com/markets).',
		vault_count: 1,
		tvl_usd: 500_000,
		one_month_apy: 0.42
	},
	directional_trading: {
		label: 'Directional trading',
		description: 'Strategies with direct market-direction exposure.',
		vault_count: 1,
		tvl_usd: 750_000,
		one_month_apy: 0.08
	},
	yield_optimisation: {
		label: 'Yield optimisation',
		description: 'Strategies that optimise yield across lending and liquidity venues.',
		vault_count: 1,
		tvl_usd: 500_000,
		one_month_apy: 0.42
	},
	unknown: {
		label: 'Unknown strategy',
		description: 'A source category that is intentionally hidden from public listings.',
		vault_count: 1,
		tvl_usd: 100_000,
		one_month_apy: null
	},
	zero_vault: {
		label: 'Zero vault',
		description: 'A registered category that does not currently have a matching vault in this fixture.',
		vault_count: 0,
		tvl_usd: 0,
		one_month_apy: null
	}
};

const solanaAccount = 'J7qhMAKnB6G5dvoAN9281ufabajKbyGQxxd2bq6R7fPJ';
const neutralTradeVault = createTestVault('Neutral Autopilot', {
	chain: 'solana',
	chain_id: 9992,
	address: makeSolanaVaultAddress(solanaAccount),
	protocol: 'Neutral Trade',
	// Keep below the default listing threshold so pagination fixtures stay stable.
	current_nav: 1_000,
	other_data: {
		morpho_vault_flags: [],
		morpho_market_flags: [],
		neutral_trade: {
			vault_address: solanaAccount,
			source_chain: 'solana',
			explorer_url: `https://solscan.io/account/${solanaAccount}`
		}
	}
});

export default defineMock({
	url: '/api/top-vaults/vaults.json',
	body: {
		generated_at: new Date().toISOString(),
		curators,
		categories,
		vaults: [
			yamlStrategyVault,
			neutralTradeVault,
			abnormalTvlBlacklistedVault,
			morphoFlaggedBlacklistedVault,
			providerRatedVault,
			providerRatedUnknownVault,
			providerRatedAmmVault,
			depositDisabledVault,
			cappedVault,
			redemptionDisabledVault,
			depositAndRedemptionDisabledVault,
			cappedAndRedemptionDisabledVault,
			lagoonClosedVault,
			lagoonPausedVault,
			privateVault,
			privateTokenisedFund,
			limitedCoverageVault,
			gmxPool,
			...apexVaults,
			...apexPaginationVaults,
			...parquetMatchedVaults,
			...returnLeaders,
			...belowTvl,
			...aboveTvl,
			...continuationVaults,
			...summaryRegressionHighReturnVaults,
			summaryRegressionAnchorVault
		]
	}
});
