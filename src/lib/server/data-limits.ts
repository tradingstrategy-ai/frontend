/**
 * Deadlines and a concurrency cap for server-side data work: DuckDB scans of the vault
 * price parquet and the R2 requests that keep it fresh.
 *
 * DuckDB's Node bindings run queries on the libuv thread pool (`UV_THREADPOOL_SIZE` in the
 * Dockerfile, see `docs/server-threadpool.md`), which file-system calls, DNS lookups and
 * static file serving share. On
 * 2026-11-19 work that never finished held every thread: static files, `/vaults/<id>/metrics`,
 * the vault hub mini charts and the glossary (its `fetch` needs a DNS lookup) all hung until
 * Cloudflare answered 504, while SSR pages without file-system work still rendered. So at
 * most `MAX_CONCURRENT_DUCKDB_QUERIES` queries run at once, leaving threads for everything
 * else, and every wait has a deadline after which the caller gets a 503.
 *
 * On 2026-12-21 all four slots stayed held for five hours without a log line, and every
 * vault chart failed until the container was restarted. So each slot holder is now tracked
 * with its phase: the waiter and deadline log lines name the holders, new callers fail fast
 * when every slot is stuck, and `/healthz` fails when all but one are, so autoheal restarts
 * the container.
 */
import { error } from '@sveltejs/kit';
import { DuckDBConnection } from '@duckdb/node-api';

/** Default deadline for a data request: DuckDB query, R2 request or first parquet download. */
export const DATA_TIMEOUT_MS = 90_000;

/**
 * Together with the image job cap in `$lib/server/image-pipeline` this stays well below the
 * libuv thread pool size, so threads remain free for file-system and DNS work.
 */
export const MAX_CONCURRENT_DUCKDB_QUERIES = 4;

/**
 * How long a slot holder may run past its deadline before it counts as stuck. A healthy
 * query stops within seconds of `interrupt()`; with the default deadline a holder is
 * stuck once it is twice `DATA_TIMEOUT_MS` old.
 */
const STUCK_GRACE_MS = DATA_TIMEOUT_MS;

/** Throw the 503 that endpoints and loaders return when data work misses its deadline. */
function dataUnavailable(message: string): never {
	console.error(message);
	error(503, 'Vault data is temporarily unavailable, please try again later');
}

/**
 * Wait for `promise` until `timeoutMs` has passed, then throw a 503. The underlying work is
 * not cancelled; pass `onTimeout` to cancel it.
 *
 * @param promise work to wait for
 * @param timeoutMs deadline in milliseconds
 * @param label name used in the log line; a function is called when the deadline passes
 * @param onTimeout called once when the deadline passes, after the 503 is logged and the caller rejected
 */
export async function withDataTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
	label: string | (() => string),
	onTimeout?: () => void
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			const name = typeof label === 'function' ? label() : label;
			try {
				dataUnavailable(`${name} did not finish within ${timeoutMs} ms`);
			} catch (e) {
				reject(e);
			}
			// Cancel last, so a cancellation that throws cannot swallow the log line or the 503
			try {
				onTimeout?.();
			} catch (e) {
				console.error(`${name}: cancelling after the deadline failed`, e);
			}
		}, timeoutMs);
	});

	try {
		return await Promise.race([promise, deadline]);
	} finally {
		clearTimeout(timer);
	}
}

type SlotHolder = {
	label: string;
	phase: 'connecting' | 'querying';
	startedAt: number;
	deadline: number;
};

let activeQueries = 0;
const queuedQueries: (() => void)[] = [];
const slotHolders = new Set<SlotHolder>();

function releaseQuerySlot() {
	const next = queuedQueries.shift();
	if (next) next();
	else activeQueries--;
}

/** Current slot holders, e.g. `vault prices <id> connecting 302 s`, for log lines and `/healthz`. */
export function describeSlotHolders(now = Date.now()): string[] {
	return [...slotHolders].map(
		({ label, phase, startedAt }) => `${label} ${phase} ${Math.round((now - startedAt) / 1000)} s`
	);
}

/** Number of slots held by work that is long past its deadline and still has not stopped. */
export function countStuckSlots(now = Date.now()): number {
	return [...slotHolders].filter((holder) => now - holder.deadline > STUCK_GRACE_MS).length;
}

/** True when every slot is stuck, so no query can run. */
export function allSlotsStuck(now = Date.now()): boolean {
	return countStuckSlots(now) >= MAX_CONCURRENT_DUCKDB_QUERIES;
}

function heldBy(): string {
	return `held by: ${describeSlotHolders().join(', ') || 'none'}`;
}

/** Take a query slot, or wait for one until `timeoutMs` has passed. */
async function acquireQuerySlot(label: string, timeoutMs: number): Promise<void> {
	if (activeQueries < MAX_CONCURRENT_DUCKDB_QUERIES) {
		activeQueries++;
		return;
	}

	// Waiting would only end in the same 503, 90 s later
	if (allSlotsStuck()) dataUnavailable(`${label} rejected: every query slot is stuck; ${heldBy()}`);

	let grant!: () => void;
	const granted = new Promise<void>((resolve) => {
		grant = resolve;
	});
	queuedQueries.push(grant);

	await withDataTimeout(
		granted,
		timeoutMs,
		() => `${label} (waiting for a query slot; ${heldBy()})`,
		() => {
			const index = queuedQueries.indexOf(grant);
			if (index >= 0) queuedQueries.splice(index, 1);
		}
	);
}

/**
 * Run DuckDB work on a fresh connection within the concurrency cap and a deadline.
 *
 * The deadline covers waiting for a slot, connecting and the query. When it passes, the
 * caller gets a 503 straight away and the query is interrupted. The slot is only released
 * once the work has actually stopped, so stuck queries cannot pile up beyond the cap; it is
 * always released then, even if closing the connection fails.
 *
 * @param label name used in log lines, e.g. `vault metrics <id>`
 * @param work queries to run on the connection
 * @param timeoutMs deadline in milliseconds, `DATA_TIMEOUT_MS` by default
 */
export async function withDuckDbConnection<T>(
	label: string,
	work: (connection: DuckDBConnection) => Promise<T>,
	timeoutMs = DATA_TIMEOUT_MS
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	await acquireQuerySlot(label, timeoutMs);

	const holder: SlotHolder = { label, phase: 'connecting', startedAt: Date.now(), deadline };
	slotHolders.add(holder);
	let connection: DuckDBConnection | undefined;
	let timedOut = false;

	const running = (async () => {
		try {
			connection = await DuckDBConnection.create();
			if (timedOut) throw new Error(`${label} connected after its deadline; query skipped`);
			holder.phase = 'querying';
			return await work(connection);
		} finally {
			try {
				connection?.closeSync();
			} catch (e) {
				console.error(`${label}: closing the DuckDB connection failed`, e);
			}
			slotHolders.delete(holder);
			releaseQuerySlot();
			if (timedOut) console.warn(`${label} released its slot ${Date.now() - deadline} ms after its deadline`);
		}
	})();
	running.catch(() => {
		// The caller sees the error, or has already received the timeout.
	});

	return withDataTimeout(
		running,
		Math.max(deadline - Date.now(), 0),
		() => `${label} (${holder.phase})`,
		() => {
			timedOut = true;
			connection?.interrupt();
		}
	);
}
