/**
 * Detects a starved libuv threadpool, for the `/healthz` container health check.
 *
 * Node runs `dns.lookup` and `fs` on the same small threadpool as sharp and DuckDB. When
 * native jobs hold every thread, both queue behind them: every server-side `fetch` and every
 * static file read hangs, while the event loop is idle and pages that need neither still
 * render. That took the site down on 2026-11-19. See `docs/server-threadpool.md`.
 *
 * Each probe is a trivial job for the pool, raced against a timer on the event loop. A
 * healthy pool answers within milliseconds, so a missed deadline means that no thread was
 * free to run it.
 */
import { lookup } from 'node:dns/promises';
import { stat } from 'node:fs/promises';

/**
 * How long a probe may wait for a free thread. Must stay below the 5 s request timeout of
 * the health check in `docker-compose.yml`: otherwise the check gives up first, and its
 * failure would not say which probe hung.
 */
export const PROBE_DEADLINE_MS = 3_000;

export type ProbeResult = {
	/** False only when the probe missed its deadline. */
	ok: boolean;
	/** Time until the probe settled, or until the deadline. */
	ms: number;
};

/**
 * Run one threadpool job and report whether the pool got round to it in time.
 *
 * @param job starts the threadpool work
 * @param deadlineMs how long to wait for it
 */
export async function probe(job: () => Promise<unknown>, deadlineMs = PROBE_DEADLINE_MS): Promise<ProbeResult> {
	const startedAt = performance.now();
	let timer: ReturnType<typeof setTimeout> | undefined;

	const missedDeadline = new Promise<false>((resolve) => {
		timer = setTimeout(() => resolve(false), deadlineMs);
	});

	// A job that fails has still been run by a thread, so the pool works. Counting an error as
	// unhealthy would make autoheal restart the site in a loop over a fault that a restart
	// cannot fix, such as a broken resolver configuration.
	const settled = job().then(
		() => true,
		() => true
	);

	try {
		const ok = await Promise.race([settled, missedDeadline]);
		return { ok, ms: Math.round(performance.now() - startedAt) };
	} finally {
		// Without this, every healthy probe would leave a timer running for the full deadline
		clearTimeout(timer);
	}
}

/** Probe both kinds of threadpool work that the site cannot serve requests without. */
export async function probeThreadpool(): Promise<{ dns: ProbeResult; fs: ProbeResult }> {
	// In parallel, so that a starved pool costs one deadline and not two
	const [dns, fs] = await Promise.all([
		// `localhost` is answered from /etc/hosts. It takes the same threadpool path as any other
		// name, but needs no DNS server: a slow or unreachable resolver would otherwise look like
		// a starved pool and restart a site that a restart cannot help.
		probe(() => lookup('localhost')),
		// The working directory always exists. `stat` needs a thread but reads no file contents.
		probe(() => stat(process.cwd()))
	]);
	return { dns, fs };
}
