import { isHttpError } from '@sveltejs/kit';
import { DuckDBConnection } from '@duckdb/node-api';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	allSlotsStuck,
	DATA_TIMEOUT_MS,
	describeSlotHolders,
	MAX_CONCURRENT_DUCKDB_QUERIES,
	withDataTimeout,
	withDuckDbConnection
} from './data-limits';
import { GET as healthz } from '../../routes/healthz/+server';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('withDataTimeout', () => {
	test('returns the result when the work finishes in time', async () => {
		await expect(withDataTimeout(Promise.resolve('ok'), 100, 'quick work')).resolves.toBe('ok');
	});

	test('answers 503 and calls onTimeout when the deadline passes', async () => {
		let cancelled = false;
		const result = withDataTimeout(new Promise(() => {}), 10, 'stuck work', () => {
			cancelled = true;
		});

		await expect(result).rejects.toSatisfy((e) => isHttpError(e, 503));
		expect(cancelled).toBe(true);
	});

	test('still answers 503 when cancelling throws', async () => {
		const result = withDataTimeout(new Promise(() => {}), 10, 'stuck work', () => {
			throw new Error('interrupt failed');
		});

		await expect(result).rejects.toSatisfy((e) => isHttpError(e, 503));
	});
});

describe('withDuckDbConnection', () => {
	test('runs at most MAX_CONCURRENT_DUCKDB_QUERIES queries at once', async () => {
		let running = 0;
		let peak = 0;

		const results = await Promise.all(
			Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES * 2 }, (_, index) =>
				withDuckDbConnection(`query ${index}`, async (connection) => {
					running++;
					peak = Math.max(peak, running);
					await sleep(20);
					const reader = await connection.runAndReadAll(`SELECT ${index}::INTEGER`);
					running--;
					return reader.getRows()[0][0];
				})
			)
		);

		expect(results).toEqual(Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES * 2 }, (_, index) => index));
		expect(peak).toBe(MAX_CONCURRENT_DUCKDB_QUERIES);
	});

	test('interrupts a query that misses its deadline and frees its slot', async () => {
		const slow = withDuckDbConnection(
			'endless query',
			(connection) => connection.runAndReadAll('SELECT count(*) FROM range(1000000000000) a, range(1000) b'),
			200
		);

		await expect(slow).rejects.toSatisfy((e) => isHttpError(e, 503));

		// Every slot must be usable again once the interrupted query has stopped
		const after = await Promise.all(
			Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES }, () =>
				withDuckDbConnection(
					'follow-up query',
					async (connection) => {
						const reader = await connection.runAndReadAll('SELECT 1');
						return reader.getRows()[0][0];
					},
					5_000
				)
			)
		);
		expect(after).toEqual(Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES }, () => 1));
	}, 15_000);
});

/** A promise with its resolve function, to release mocked work at a chosen moment. */
function deferred<T = void>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

function fakeConnection(overrides: Partial<Record<'closeSync' | 'interrupt', () => void>> = {}) {
	return { closeSync: vi.fn(), interrupt: vi.fn(), ...overrides } as unknown as DuckDBConnection;
}

/** All slots must be free again, or a later test would wait behind a leaked one. */
async function expectAllSlotsFree() {
	expect(describeSlotHolders()).toEqual([]);
	const results = await Promise.all(
		Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES }, () =>
			withDuckDbConnection('follow-up', async () => 'ok', 5_000)
		)
	);
	expect(results).toEqual(Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES }, () => 'ok'));
}

describe('/healthz with a partial jam', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	test('fails when all but one slot are stuck, while the last slot still serves', async () => {
		const connecting = deferred<DuckDBConnection>();
		const create = vi.spyOn(DuckDBConnection, 'create');
		for (let i = 1; i < MAX_CONCURRENT_DUCKDB_QUERIES; i++) create.mockReturnValueOnce(connecting.promise);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});

		await Promise.all(
			Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES - 1 }, (_, index) =>
				withDuckDbConnection(`stuck ${index}`, async () => 'never', 10).catch((e) => e)
			)
		);
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(Date.now() + 2 * DATA_TIMEOUT_MS);

		expect(allSlotsStuck()).toBe(false);
		const response = await healthz();
		expect(response.status).toBe(503);
		expect((await response.json()).stuckSlots).toBe(MAX_CONCURRENT_DUCKDB_QUERIES - 1);
		await expect(withDuckDbConnection('last slot', async () => 'ok')).resolves.toBe('ok');

		vi.useRealTimers();
		connecting.resolve(fakeConnection());
		await vi.waitFor(() => expect(describeSlotHolders()).toEqual([]));
		vi.restoreAllMocks();
		await expectAllSlotsFree();
	});
});

describe('withDuckDbConnection slot cleanup', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	test('a connection that arrives after the deadline runs no SQL and frees its slot', async () => {
		const connecting = deferred<DuckDBConnection>();
		vi.spyOn(DuckDBConnection, 'create').mockReturnValueOnce(connecting.promise);
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const work = vi.fn(async () => 'never');

		const result = withDuckDbConnection('late connect', work, 20);
		await expect(result).rejects.toSatisfy((e) => isHttpError(e, 503));
		expect(logged).toHaveBeenCalledWith(expect.stringContaining('late connect (connecting) did not finish'));
		expect(describeSlotHolders()).toEqual([expect.stringMatching(/^late connect connecting \d+ s$/)]);

		const connection = fakeConnection();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		connecting.resolve(connection);
		await vi.waitFor(() => expect(connection.closeSync).toHaveBeenCalled());
		expect(work).not.toHaveBeenCalled();
		await expectAllSlotsFree();
	});

	test('a failing close still frees the slot', async () => {
		const connection = fakeConnection({
			closeSync: () => {
				throw new Error('close failed');
			}
		});
		vi.spyOn(DuckDBConnection, 'create').mockResolvedValueOnce(connection);
		vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(withDuckDbConnection('close fails', async () => 'ok')).resolves.toBe('ok');
		await expectAllSlotsFree();
	});

	test('a synchronous throw from the work frees the slot', async () => {
		vi.spyOn(DuckDBConnection, 'create').mockResolvedValueOnce(fakeConnection());
		const work = (() => {
			throw new Error('sync throw');
		}) as unknown as () => Promise<never>;

		await expect(withDuckDbConnection('sync throw', work)).rejects.toThrow('sync throw');
		await expectAllSlotsFree();
	});

	test('a failing interrupt still answers 503, and the slot is freed once the work stops', async () => {
		const connection = fakeConnection({
			interrupt: () => {
				throw new Error('interrupt failed');
			}
		});
		vi.spyOn(DuckDBConnection, 'create').mockResolvedValueOnce(connection);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const stuck = deferred();

		const result = withDuckDbConnection('interrupt fails', () => stuck.promise, 20);
		await expect(result).rejects.toSatisfy((e) => isHttpError(e, 503));

		stuck.resolve();
		await vi.waitFor(() => expect(describeSlotHolders()).toEqual([]));
		await expectAllSlotsFree();
	});

	test('when every slot is stuck, new callers fail at once and /healthz fails', async () => {
		const connecting = deferred<DuckDBConnection>();
		vi.spyOn(DuckDBConnection, 'create').mockReturnValue(connecting.promise);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});

		const holders = Array.from({ length: MAX_CONCURRENT_DUCKDB_QUERIES }, (_, index) =>
			withDuckDbConnection(`stuck ${index}`, async () => 'never', 10).catch((e) => e)
		);
		await Promise.all(holders);
		expect(allSlotsStuck()).toBe(false);
		expect((await healthz()).status).toBe(200);

		// Every holder is now past its deadline by more than the grace period
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(Date.now() + 2 * DATA_TIMEOUT_MS);
		expect(allSlotsStuck()).toBe(true);

		const startedAt = performance.now();
		await expect(withDuckDbConnection('new caller', async () => 'ok')).rejects.toSatisfy((e) => isHttpError(e, 503));
		expect(performance.now() - startedAt).toBeLessThan(100);

		const response = await healthz();
		expect(response.status).toBe(503);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect((await response.json()).duckdbSlotHolders).toHaveLength(MAX_CONCURRENT_DUCKDB_QUERIES);

		vi.useRealTimers();
		connecting.resolve(fakeConnection());
		await vi.waitFor(() => expect(describeSlotHolders()).toEqual([]));
		vi.restoreAllMocks();
		await expectAllSlotsFree();
	});
});
