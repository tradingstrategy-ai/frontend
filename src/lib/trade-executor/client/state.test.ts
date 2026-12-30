import { describe, expect, test, vi } from 'vitest';
import state from '../../../../tests/mocks/strategies/defi-ecosystem-vault-state.mock.json';
import { getStrategyState } from './state';

vi.mock('../schemas/configuration', () => ({
	configuredStrategies: new Map([['defi-ecosystem-vault', { url: 'https://executor.test' }]])
}));

const id = 'defi-ecosystem-vault';
const retry = { retryDelayMs: 0 };

const ok = () => Response.json(state.body);
const failure = (status: number) => () => new Response('failed', { status });
const networkError = () => {
	throw new TypeError('Failed to fetch');
};
const invalidJson = () => new Response('{"created_at": 1', { status: 200 });

function mockFetch(...answers: (() => Response)[]) {
	return vi.fn<Fetch>(async () => answers.shift()!());
}

describe('getStrategyState', () => {
	test.each([
		['a network error', networkError],
		['a 502 answer', failure(502)],
		['a body that is not valid JSON', invalidJson]
	])('retries once after %s', async (_, first) => {
		const fetch = mockFetch(first, ok);
		await expect(getStrategyState(fetch, id, retry)).resolves.toHaveProperty('portfolio');
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	test('gives up after the second failure', async () => {
		const fetch = mockFetch(networkError, failure(502));
		await expect(getStrategyState(fetch, id, retry)).rejects.toMatchObject({ status: 503 });
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	test.each([
		['a 404 answer', failure(404)],
		['a state that fails validation', () => Response.json({})]
	])('does not retry after %s', async (_, first) => {
		const fetch = mockFetch(first);
		await expect(getStrategyState(fetch, id, retry)).rejects.toThrow();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	test('asks the executor before reusing a cached state', async () => {
		const fetch = mockFetch(ok);
		await getStrategyState(fetch, id);
		expect(fetch).toHaveBeenCalledWith('https://executor.test/state', { cache: 'no-cache' });
	});

	test('does not retry by default', async () => {
		const fetch = mockFetch(networkError);
		await expect(getStrategyState(fetch, id)).rejects.toMatchObject({ status: 503 });
		expect(fetch).toHaveBeenCalledTimes(1);
	});
});
