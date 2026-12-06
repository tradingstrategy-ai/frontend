import { describe, expect, it } from 'vitest';
import { getRiskRatingTvlBands } from './risk-rating-statistics';
import { createTestVault } from './test-utils';

describe('getRiskRatingTvlBands', () => {
	it('uses compact CORE3 letter ratings and their existing risk tones', () => {
		const saferVault = createTestVault('Safer CORE3 vault', {
			current_nav: 75,
			core3: {
				risk_score: 10,
				risk_rating_label: 'AA',
				market_cap: null,
				core3_ranking: null,
				data_coverage: null,
				confidence: null
			}
		});
		const riskierVault = createTestVault('Riskier CORE3 vault', {
			current_nav: 25,
			core3: {
				risk_score: 90,
				risk_rating_label: 'D',
				market_cap: null,
				core3_ranking: null,
				data_coverage: null,
				confidence: null
			}
		});

		const bands = getRiskRatingTvlBands({
			generated_at: '2026-07-30T11:30:40Z',
			vaults: [saferVault, riskierVault],
			core3_protocols: {},
			curators: {},
			categories: {}
		});

		expect(bands).toMatchObject([
			{ label: 'AA', name: 'AA · lowest risk', tvl: 75, tone: 'excellent' },
			{ label: 'D', name: 'D · highest risk', tvl: 25, tone: 'poor' }
		]);
	});
});
