import { lookup } from 'node:dns/promises';
import { stat } from 'node:fs/promises';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { GET as healthz } from '../../routes/healthz/+server';
import { probe, PROBE_DEADLINE_MS } from './threadpool-probe';

// Vitest reads named imports of Node built-ins from the default export, so both must carry the mock
vi.mock('node:dns/promises', () => {
	const lookup = vi.fn();
	return { lookup, default: { lookup } };
});
vi.mock('node:fs/promises', () => {
	const stat = vi.fn();
	return { stat, default: { stat } };
});

/** Work that never gets a thread, as when native jobs hold the whole pool. */
const hang = () => new Promise<never>(() => {});

beforeEach(() => {
	vi.useRealTimers();
	vi.mocked(lookup).mockResolvedValue({ address: '127.0.0.1', family: 4 } as never);
	vi.mocked(stat).mockResolvedValue({} as never);
});

describe('probe', () => {
	test('passes when the job settles in time', async () => {
		expect((await probe(async () => 'done')).ok).toBe(true);
	});

	test('fails when the job misses the deadline', async () => {
		expect((await probe(hang, 10)).ok).toBe(false);
	});

	test('passes when the job fails, because a thread did run it', async () => {
		expect((await probe(() => Promise.reject(new Error('ENOTFOUND')))).ok).toBe(true);
	});
});

describe('/healthz threadpool check', () => {
	test('answers 200 when DNS and files respond', async () => {
		const response = await healthz();
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ ok: true, threadpool: { dns: { ok: true }, fs: { ok: true } } });
	});

	test.each([
		['DNS lookups', 'dns', () => vi.mocked(lookup).mockImplementation(hang as never)],
		['file reads', 'fs', () => vi.mocked(stat).mockImplementation(hang as never)]
	])('answers 503 and names the probe when %s hang', async (_, name, starve) => {
		starve();
		vi.useFakeTimers();
		const pending = healthz();
		await vi.advanceTimersByTimeAsync(PROBE_DEADLINE_MS);

		const response = await pending;
		expect(response.status).toBe(503);
		const body = await response.json();
		expect(body).toMatchObject({ ok: false, stuckSlots: 0 });
		expect(body.threadpool[name].ok).toBe(false);
	});
});
