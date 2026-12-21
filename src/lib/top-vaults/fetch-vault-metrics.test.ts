import { describe, expect, test, vi } from 'vitest';
import { fetchVaultMetrics } from './fetch-vault-metrics';

const payload = { price: [[1, 1.5]], tvl: [[1, 100]] };
const answer = (status: number) => new Response(JSON.stringify(status === 200 ? payload : {}), { status });

describe('fetchVaultMetrics', () => {
	test('retries once after a 503', async () => {
		const fetchFn = vi.fn().mockResolvedValueOnce(answer(503)).mockResolvedValueOnce(answer(200));

		await expect(fetchVaultMetrics('vault-a', new AbortController().signal, fetchFn, 1)).resolves.toEqual(payload);
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(fetchFn).toHaveBeenLastCalledWith('/vaults/vault-a/metrics.bin', expect.anything());
	});

	test('does not retry other errors, and fails after a second 503', async () => {
		const notFound = vi.fn().mockResolvedValue(answer(404));
		await expect(fetchVaultMetrics('vault-a', new AbortController().signal, notFound, 1)).rejects.toThrow('404');
		expect(notFound).toHaveBeenCalledTimes(1);

		const unavailable = vi.fn().mockResolvedValue(answer(503));
		await expect(fetchVaultMetrics('vault-a', new AbortController().signal, unavailable, 1)).rejects.toThrow('503');
		expect(unavailable).toHaveBeenCalledTimes(2);
	});

	test('aborting during the retry wait stops before the second request', async () => {
		const controller = new AbortController();
		const fetchFn = vi.fn().mockResolvedValue(answer(503));

		const result = fetchVaultMetrics('vault-a', controller.signal, fetchFn, 10_000);
		await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
		controller.abort();

		await expect(result).rejects.toThrow();
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	test('passes the signal to every request', async () => {
		const controller = new AbortController();
		const fetchFn = vi.fn().mockResolvedValueOnce(answer(503)).mockResolvedValueOnce(answer(200));

		await fetchVaultMetrics('vault-a', controller.signal, fetchFn, 1);
		for (const [, init] of fetchFn.mock.calls) expect(init.signal).toBe(controller.signal);
	});
});
