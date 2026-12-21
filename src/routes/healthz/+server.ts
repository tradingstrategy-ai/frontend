/**
 * Container health check, used by the Compose `healthcheck` on harris2 so autoheal restarts
 * the frontend when its DuckDB query slots are stuck. `/` cannot detect that: it renders
 * without DuckDB, so on 2026-12-21 the container stayed healthy for five hours while every
 * vault chart failed.
 *
 * This runs no query, because a query would queue behind the stuck ones.
 */
import { json } from '@sveltejs/kit';
import { countStuckSlots, describeSlotHolders, MAX_CONCURRENT_DUCKDB_QUERIES } from '$lib/server/data-limits';

/** One working slot cannot carry the site's chart traffic, so do not wait for the last one to jam. */
const UNHEALTHY_STUCK_SLOTS = MAX_CONCURRENT_DUCKDB_QUERIES - 1;

export function GET() {
	const stuckSlots = countStuckSlots();
	const ok = stuckSlots < UNHEALTHY_STUCK_SLOTS;
	return json(
		{ ok, stuckSlots, duckdbSlotHolders: describeSlotHolders() },
		{ status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } }
	);
}
