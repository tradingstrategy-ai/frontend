/**
 * The paid-data journey (pricing page → Creem checkout → redirect to the datasets page) must
 * keep working when the Trading Strategy backend API is down or retired. These tests run the
 * two page loaders with a `fetch` that fails every backend request and records it.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

// vi.mock factories are hoisted above imports, so shared values must be hoisted too.
const { BACKEND_URL } = vi.hoisted(() => ({ BACKEND_URL: 'https://backend.test/api' }));

// The Sentry Vite plugin wraps every `+page.server` load; unwrap it so the loaders import
// outside the SvelteKit runtime.
vi.mock('@sentry/sveltekit', () => ({
	wrapServerLoadWithSentry: <T>(load: T) => load,
	wrapLoadWithSentry: <T>(load: T) => load
}));

vi.mock('$lib/config', () => ({
	backendUrl: BACKEND_URL,
	sampleDataUrl: 'https://samples.test'
}));

vi.mock('$lib/top-vaults/cache', () => ({
	getCachedTopVaults: vi.fn(async () => ({
		vaults: [
			{ chain: 1, protocol: 'Morpho', stablecoinish: true },
			{ chain: 8453, protocol: 'Euler', stablecoinish: false }
		]
	}))
}));

vi.mock('$lib/top-vaults/helpers', () => ({
	calculateTotalTvl: () => 1_000_000,
	isEligibleFrontpageVault: () => true,
	meetsMinTvl: () => true
}));

// Only used by the pricing loader's dev-only fallback; its import chain needs the SvelteKit runtime.
vi.mock('$lib/top-vaults/schemas', () => ({ slimVaultChartDataSchema: { parse: (value: unknown) => value } }));

vi.mock('$lib/r2/client', () => ({ isR2Configured: () => true }));

vi.mock('$lib/top-vaults/server-config', () => {
	const meta = async () => ({ size: 10, lastModified: new Date('2026-01-01T00:00:00Z') });
	return { headTopVaults: meta, headVaultPrices: meta, headVaultDataset: meta };
});

import { load as loadPricing } from './+page.server';
import { load as loadDatasets } from '../vaults/datasets/+page.server';

const backendCalls: string[] = [];

/** Fails backend requests the way a stopped server does; answers everything else. */
const fetchWithBackendDown = vi.fn(async (input: RequestInfo | URL) => {
	const url = String(input);
	if (url.startsWith(BACKEND_URL)) {
		backendCalls.push(url);
		throw new TypeError('fetch failed');
	}
	return new Response(null, { status: 200, headers: { 'content-length': '5' } });
});

function datasetsEvent(search: string) {
	const setHeaders = vi.fn();
	const event = { fetch: fetchWithBackendDown, setHeaders, url: new URL(`https://site.test/vaults/datasets${search}`) };
	return { event: event as never, setHeaders };
}

describe('Creem checkout journey with the backend down', () => {
	beforeEach(() => {
		backendCalls.length = 0;
		fetchWithBackendDown.mockClear();
	});

	test('pricing page loads its statistics without the backend', async () => {
		const data = await loadPricing({ fetch: fetchWithBackendDown } as never);

		expect(data).toEqual({ stats: { chains: 2, protocols: 2, stablecoinVaults: 1, trackedTvl: 1_000_000 } });
		expect(backendCalls).toEqual([]);
	});

	test('pricing page links to Creem checkout directly, not through the backend', async () => {
		const { readFile } = await import('node:fs/promises');
		const source = await readFile('src/routes/pricing/+page.svelte', 'utf8');

		expect(source).toMatch(/const checkoutUrl = 'https:\/\/www\.creem\.io\/payment\/prod_[A-Za-z0-9]+'/);
		expect(source).not.toMatch(/backendUrl|fetchPublicApi/);
	});

	test('datasets page renders the post-purchase state after the Creem redirect', async () => {
		const { event, setHeaders } = datasetsEvent('?checkout_id=ch_123&product_id=prod_1&signature=abc');
		const data = await loadDatasets(event);

		expect(data.purchaseComplete).toBe(true);
		expect(data.datasets).toHaveLength(7);
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
		expect(backendCalls).toEqual([]);
	});

	test('datasets page renders normally without a checkout redirect', async () => {
		const { event } = datasetsEvent('');
		const data = await loadDatasets(event);

		expect(data.purchaseComplete).toBe(false);
		expect(data.datasets.filter((dataset) => dataset.free)).toHaveLength(2);
		expect(backendCalls).toEqual([]);
	});
});
