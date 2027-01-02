import { describe, expect, test } from 'vitest';
import {
	buildProtocolMiniChartPayload,
	PROTOCOL_MINI_CHART_TVL_OUTLIER_THRESHOLD,
	type ProtocolMiniChartDailyRow
} from './protocol-mini-chart';

function createRows(
	id: string,
	tvl: number,
	startPrice: number,
	endPrice: number,
	days = 31
): ProtocolMiniChartDailyRow[] {
	return Array.from({ length: days }, (_, index) => {
		const date = new Date('2026-01-01T00:00:00Z');
		date.setUTCDate(date.getUTCDate() + index);
		const progress = index / (days - 1);

		return {
			id,
			day: date.toISOString().slice(0, 10),
			tvl,
			sharePrice: startPrice + (endPrice - startPrice) * progress
		};
	});
}

describe('buildProtocolMiniChartPayload', () => {
	test('aggregates TVL and calculates TVL-weighted 30 day annualised APY', () => {
		const rows = [...createRows('vault-a', 100, 1, 1.01), ...createRows('vault-b', 300, 1, 1.02)];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600, new Date('2026-02-01T00:00:00Z'));
		const latest = payload.points.at(-1);

		expect(payload.points).toHaveLength(31);
		expect(payload.meta).toMatchObject({
			vaultCount: 2,
			rawDailyVaultPoints: 62,
			excludedOutlierPoints: 0,
			pointsWithApy: 1
		});
		expect(latest?.date).toBe('2026-01-31');
		expect(latest?.tvl).toBe(400);
		expect(latest?.apy).toBeCloseTo(0.236, 2);
	});

	test('forward fills TVL when a vault has missing daily rows', () => {
		const rows = [
			...createRows('vault-a', 100, 1, 1.01),
			...createRows('vault-b', 300, 1, 1.02).filter((row) => row.day !== '2026-01-20')
		];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600);
		const missingDay = payload.points.find((point) => point.date === '2026-01-20');

		expect(missingDay?.tvl).toBe(400);
	});

	test('includes TVL rows without a usable share price', () => {
		const rows = [...createRows('vault-a', 100, 1, 1.01), ...createRows('vault-without-price', 300, 0, 0)];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600);
		const latest = payload.points.at(-1);

		expect(latest?.tvl).toBe(400);
		expect(latest?.apy).toBeCloseTo(0.129, 2);
	});

	test('excludes TVL outlier rows using the shared vault outlier threshold', () => {
		const rows = [
			...createRows('vault-a', 100, 1, 1.01),
			...createRows('vault-outlier', PROTOCOL_MINI_CHART_TVL_OUTLIER_THRESHOLD + 1, 1, 1.01)
		];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600);
		const latest = payload.points.at(-1);

		expect(payload.meta).toMatchObject({
			rawDailyVaultPoints: 62,
			excludedOutlierPoints: 31
		});
		expect(latest?.tvl).toBe(100);
	});

	test('uses table-compatible APY override for the latest point', () => {
		const rows = [...createRows('vault-a', 100, 1, 1.01), ...createRows('vault-b', 300, 1, 1.02)];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600, {
			generatedAt: new Date('2026-02-01T00:00:00Z'),
			latestApyRows: [
				{ id: 'vault-a', tvl: 100, apy: 0.03 },
				{ id: 'vault-b', tvl: 300, apy: 0.05 }
			]
		});

		expect(payload.points.at(-1)?.apy).toBeCloseTo(0.045);
	});

	test('supports TVL-weighted 90 day annualised returns', () => {
		const rows = [...createRows('vault-a', 100, 1, 1.03, 91), ...createRows('vault-b', 300, 1, 1.06, 91)];
		const payload = buildProtocolMiniChartPayload(rows, 2, 3600, {
			generatedAt: new Date('2026-04-02T00:00:00Z'),
			lookbackDays: 90
		});
		const latest = payload.points.at(-1);

		expect(payload.points).toHaveLength(91);
		expect(payload.meta.pointsWithApy).toBe(1);
		expect(latest?.date).toBe('2026-04-01');
		expect(latest?.tvl).toBe(400);
		expect(latest?.apy).toBeCloseTo(0.232, 2);
	});

	describe('TVL-weighted median', () => {
		// build the last point from fixed table returns, so the inputs are exact
		function getLastPoint(returns: [tvl: number, apy: number | null][]) {
			return buildProtocolMiniChartPayload(createRows('vault', 100, 1, 1.01), returns.length, 3600, {
				latestApyRows: returns.map(([tvl, apy], index) => ({ id: `vault-${index}`, tvl, apy }))
			}).points.at(-1);
		}

		test.each<[string, [number, number | null][], number | null]>([
			['the return in the middle of the TVL', [[100, 0.3], [100, 0.1], [100, 0.2]], 0.2], // prettier-ignore
			['the lower return when TVL splits evenly', [[100, 0.2], [100, 0.1]], 0.1], // prettier-ignore
			['the return of a vault with most of the TVL', [[10, 0], [10, 0], [10, 0], [70, 0.08]], 0.08], // prettier-ignore
			['the only return in a group of one', [[100, -0.05]], -0.05],
			['a return at the threshold but none above it', [[100, 10], [500, 10.1]], 10], // prettier-ignore
			['a median without zero-TVL vaults', [[0, -0.9], [0, -0.8], [100, 0.1], [50, 0.2]], 0.1], // prettier-ignore
			['a median without vaults that have no return', [[500, null], [100, 0.1]], 0.1] // prettier-ignore
		])('uses %s', (_, returns, expected) => {
			expect(getLastPoint(returns)?.apyMedian).toBe(expected);
		});

		test('barely moves when one large vault loses money, unlike the mean', () => {
			const others: [number, number][] = [[300, 0.06], [300, 0.07], [300, 0.08]]; // prettier-ignore
			const before = getLastPoint([...others, [100, 0.07]]);
			const after = getLastPoint([...others, [100, -0.63]]);

			expect(before?.apy).toBeCloseTo(0.07);
			expect(after?.apy).toBeCloseTo(0);
			expect(before?.apyMedian).toBe(0.07);
			expect(after?.apyMedian).toBe(0.07);
		});

		test('uses the same historical returns and filters as the mean', () => {
			const rows = [
				...createRows('vault-a', 100, 1, 1.01),
				...createRows('vault-b', 300, 1, 1.02),
				...createRows('vault-zero-tvl', 0, 1, 0.5),
				...createRows('vault-above-threshold', 1000, 1, 2)
			];
			const points = buildProtocolMiniChartPayload(rows, 4, 3600).points;

			expect(points.at(-1)?.apy).toBeCloseTo(0.236, 2);
			expect(points.at(-1)?.apyMedian).toBeCloseTo(0.273, 2);
			expect(points[0]).toMatchObject({ apy: null, apyMedian: null });
		});

		test('has no mean or median when every vault with a return has zero TVL', () => {
			const points = buildProtocolMiniChartPayload(createRows('vault-a', 0, 1, 1.01), 1, 3600).points;

			expect(points.at(-1)).toMatchObject({ tvl: 0, apy: null, apyMedian: null });
		});

		test('replaces both values of the last point only', () => {
			const rows = [...createRows('vault-a', 100, 1, 1.01, 32), ...createRows('vault-b', 300, 1, 1.02, 32)];
			const original = buildProtocolMiniChartPayload(rows, 2, 3600).points;
			const overridden = buildProtocolMiniChartPayload(rows, 2, 3600, {
				latestApyRows: [
					{ id: 'vault-a', tvl: 100, apy: 0.03 },
					{ id: 'vault-b', tvl: 300, apy: 0.05 }
				]
			}).points;

			expect(overridden.at(-1)?.apy).toBeCloseTo(0.045);
			expect(overridden.at(-1)?.apyMedian).toBe(0.05);
			expect(overridden.slice(0, -1)).toEqual(original.slice(0, -1));
		});

		test('keeps the historical values when no table return is usable', () => {
			const rows = createRows('vault-a', 100, 1, 1.01);
			const original = buildProtocolMiniChartPayload(rows, 1, 3600).points.at(-1);
			const point = buildProtocolMiniChartPayload(rows, 1, 3600, {
				latestApyRows: [{ id: 'vault-a', tvl: 100, apy: null }]
			}).points.at(-1);

			expect(original?.apyMedian).not.toBeNull();
			expect(point).toEqual(original);
		});
	});
});
