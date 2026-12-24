/**
 * Container health check, polled by the Compose `healthcheck` on harris2. Docker accepts only
 * one check per container, so this endpoint covers every hang that leaves the process running
 * and `/` rendering. After three failures in a row autoheal restarts the frontend.
 *
 * It answers 503 when either of these is true:
 *
 * 1. DuckDB query slots are stuck. On 2026-12-21 the container stayed healthy for five hours
 *    while every vault chart failed.
 * 2. The libuv threadpool is starved, so DNS lookups and file reads hang. On 2026-11-19 this
 *    took down every server-side `fetch` and every static file.
 *
 * The two are separate faults. Stuck queries hold at most four of the 32 pool threads, so DNS
 * and files keep working; and sharp or other native work can fill the pool with no query stuck.
 *
 * Only add a check here if restarting the container fixes what it detects. A failing backend,
 * Ghost or R2 must not be checked: it would restart a working frontend in a loop.
 */
import { json } from '@sveltejs/kit';
import { countStuckSlots, describeSlotHolders, MAX_CONCURRENT_DUCKDB_QUERIES } from '$lib/server/data-limits';
import { probeThreadpool } from '$lib/server/threadpool-probe';

/** One working slot cannot carry the site's chart traffic, so do not wait for the last one to jam. */
const UNHEALTHY_STUCK_SLOTS = MAX_CONCURRENT_DUCKDB_QUERIES - 1;

export async function GET() {
	// Reads counters only. Running a query here would queue behind the stuck ones.
	const stuckSlots = countStuckSlots();
	const duckdbOk = stuckSlots < UNHEALTHY_STUCK_SLOTS;

	// Always answers within the probe deadline, even when no pool thread is free
	const threadpool = await probeThreadpool();
	const threadpoolOk = threadpool.dns.ok && threadpool.fs.ok;

	const ok = duckdbOk && threadpoolOk;
	return json(
		// Report every check, not only the failed one: the response is what an operator has to
		// tell the two faults apart before autoheal restarts the container and clears them.
		{ ok, stuckSlots, duckdbSlotHolders: describeSlotHolders(), threadpool },
		// `no-store`: a cached 200 would hide a fault, and a cached 503 would outlive the restart
		{ status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } }
	);
}
