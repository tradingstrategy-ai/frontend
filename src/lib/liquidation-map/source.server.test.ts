import { beforeEach, expect, test, vi } from 'vitest';
import { createSampleDashboard } from './dashboard-sample';
import { createSampleFiles } from './sample';
import { fetchDashboard, fetchLiquidationMap } from './source.server';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$env/dynamic/private', () => ({ env }));

beforeEach(() => {
	env.TS_PRIVATE_LIQUIDATION_MAP_URL = undefined;
});

test('uses simulated data, marked as such, when no source is configured', async () => {
	const fetch = vi.fn();
	const map = await fetchLiquidationMap(fetch, 'ETH', 'everyone');
	expect(map.sample).toBe(true);
	expect(fetch).not.toHaveBeenCalled();
});

test('reads the files of the selected coin and group from the configured source', async () => {
	env.TS_PRIVATE_LIQUIDATION_MAP_URL = 'https://source.test/';
	const files = createSampleFiles('SOL', 'profitable');
	const fetch = vi.fn(async (url: string) =>
		Response.json(url.includes('trigger_map') ? { ...files.triggers, createdAt: 5 } : files.liquidations)
	);
	const map = await fetchLiquidationMap(fetch as unknown as typeof globalThis.fetch, 'SOL', 'profitable');
	expect(fetch.mock.calls.map(([url]) => url)).toEqual([
		'https://source.test/liquidation_map_profitable/latest/SOL.json',
		'https://source.test/trigger_map_profitable/latest/SOL.json'
	]);
	expect(map).toMatchObject({ sample: false, createdAt: 5, profitCoverage: 0.95 });
});

test.each([
	['an error status', async () => new Response('', { status: 502 })],
	['an unexpected format', async () => Response.json({ bins: 'none' })]
])('never falls back to simulated data on %s', async (_, respond) => {
	env.TS_PRIVATE_LIQUIDATION_MAP_URL = 'https://source.test';
	await expect(fetchLiquidationMap(vi.fn(respond), 'BTC', 'everyone')).rejects.toThrow();
	await expect(fetchDashboard(vi.fn(respond), 'BTC')).rejects.toThrow();
});

test('reads the combined exchange data of the selected coin', async () => {
	const fetch = vi.fn(async () => Response.json(createSampleDashboard('ETH')));
	expect((await fetchDashboard(fetch, 'ETH')).coin).toBe('ETH');
	expect(fetch).not.toHaveBeenCalled();

	env.TS_PRIVATE_LIQUIDATION_MAP_URL = 'https://source.test';
	await fetchDashboard(fetch, 'ETH');
	expect(fetch).toHaveBeenCalledWith('https://source.test/dashboard/latest/ETH.json', expect.anything());
});
