# DuckDB query slot recovery plan

## Problem

On 21 December 2026, from 08:57 UTC, every vault chart on the site failed for five hours. All four DuckDB query slots in [data-limits.ts](../../src/lib/server/data-limits.ts) were held and never released, so every later query waited 90 s for a slot and got a 503. Visitors saw a Cloudflare 504 after 20 s instead, because Caddy's `response_header_timeout` for the frontend is 20 s. The container stayed `healthy`, because its health check fetches `/`, which needs no DuckDB. `docker restart frontend-frontend-1` fixed it.

The trigger was a burst of `/vaults/<id>/metrics.bin` requests for Arbitrum vaults in address order. The cause of the lost slots is unknown: the slot holders logged nothing. Reading `withDuckDbConnection`, two paths lose a slot without a log line:

- `DuckDBConnection.create()` never settles. It runs after the slot is taken and before any deadline starts.
- `connection.closeSync()` throws in the cleanup `.finally`, so `releaseQuerySlot()` is skipped.

## Goal

1. Neither path can lose a slot silently.
2. If slots are lost some other way, the log says which query holds each one and in which phase.
3. A jammed container fails fast and is restarted by autoheal.

Steps 1 to 5 are small and mostly in `data-limits.ts`. They add no dependency and no new module. Step 6 upgrades DuckDB and Node.js in the same pull request.

## Changes

### 1. Fix the slot lifecycle in `withDuckDbConnection`

- Run connect, work and close inside one `async` function with a single `try`/`finally`. The `finally` closes the connection inside its own `try`/`catch`, logs a close failure, and always calls `releaseQuerySlot()`.
- Start the deadline before `DuckDBConnection.create()`, not after it.
- If the deadline passed while connecting, close the connection and run no SQL.
- In `withDataTimeout`, log the timeout before calling `onTimeout`, and wrap the `interrupt()` call in `try`/`catch`. Today a throwing `interrupt()` would suppress the log line and the 503.
- Keep the existing rule: a timed-out slot stays held until its work really settles. Releasing early would let stuck work pile up past the cap.

### 2. Log who holds the slots

Keep a `Set` of current holders: `{ label, phase: 'connecting' | 'querying', startedAt }`. Add to it when a slot is granted, remove in the `finally`.

- When a holder passes its deadline, log `<label> (connecting) did not finish within <ms> ms`. No Sentry call: `@sentry/sveltekit` cannot be imported into server modules under the jsdom unit tests, and `/healthz` with autoheal already handles recovery.
- When a holder settles after its deadline, log how late it was.
- Append the holders to the existing waiter line, so every one of them names the culprits:

  ```text
  vault prices <146-0x94…> (waiting for a query slot) did not finish within 90000 ms; held by: vault prices <42161-0x99…> connecting 5h02m, …
  ```

That is the whole logging change. Next time, the first log line of the jam says whether the holders are connecting or querying, and for how long.

### 3. Fail fast and let autoheal restart

Add one helper, `allSlotsStuck()`: true when all four slots are held and every holder is older than twice `DATA_TIMEOUT_MS`.

- In `acquireQuerySlot`, throw the 503 immediately when `allSlotsStuck()` is true, instead of queueing for 90 s.
- Add `src/routes/healthz/+server.ts`: return 503 when three of the four slots are stuck, otherwise 200 with the holder list as JSON. One working slot cannot carry the chart traffic, so the health check does not wait for the last slot to jam.
- Point the Compose health check at `/healthz` in `/home/ubuntu/frontend/docker-compose.yml` on harris2. The repository's [docker-compose.yml](../../docker-compose.yml) has no `healthcheck` block, so copy the server's block into it. Apply with `update-production.sh`; `docker restart` keeps the old health check.

The rule cannot trip under ordinary load: a healthy query finishes or is interrupted at 90 s, so four holders older than 3 minutes means nothing is moving. With the existing `interval: 30s` and `retries: 3`, autoheal restarts the container about 5 minutes after a jam starts.

### 4. Answer before Caddy's 20 s timeout

In the `GET` handler of [metrics/+server.ts](../../src/routes/vaults/[vault=vaultId]/metrics/+server.ts), wrap the call in the existing helper: `withDataTimeout(getVaultMetrics(id), 15_000, …)`. The shared query keeps running and fills the cache for the next request. `VaultPriceChart.svelte` retries once after 3 s on a 503, so a slow first request after a restart still draws the chart. The fetch lives in `fetch-vault-metrics.ts` and takes an `AbortSignal`; the chart aborts it when it moves to another vault, so a late answer for the previous vault cannot replace the new vault's data. Do the same in the other chart-data endpoints only if they show 504s in practice.

### 5. Capture evidence before a manual restart

`scripts/diagnostic-report.js`, imported first by `scripts/server.js`, turns on Node's built-in diagnostic report on `SIGUSR2`. The report must not contain the environment variables, which hold every secret. Setting `process.report.excludeEnv` at runtime covers only the main thread, and the worker thread that Sentry starts still lists them. So the Dockerfile sets `NODE_OPTIONS=--report-exclude-env`, and the module enables reports only when that flag is present. The report covers the main thread only, not DuckDB's worker threads. Add this to the [frontend operations guide](https://github.com/tradingstrategy-ai/strategies/blob/master/docs/services/frontend.md) in the strategies repository, to run before restarting a jammed container:

```shell
curl -sS --max-time 5 http://127.0.0.1:3000/healthz > healthz.json
docker logs --since 6h frontend-frontend-1 > frontend.log 2>&1
docker kill --signal=SIGUSR2 frontend-frontend-1
```

### 6. Upgrade DuckDB and Node.js

Shipped in the same pull request, at the operator's request on 21 December 2026.

- `@duckdb/node-api` from 1.4.2-r.1 to 1.5.6-r.2, the latest 1.x. DuckDB 1.5.1 stopped the parquet reader from holding a global lock while it initialises a scan, and 1.5.5 fixed a deadlock in the temporary memory manager. Either could explain the stuck slots, but neither is confirmed as the cause. DuckDB 2.0 was left out: it is a breaking release, and its latest Node build was published the same day.
- Node.js from 24.22.1 to 24.24.0, a security release in the same long-term-support line. The version is pinned in `.nvmrc`, the `engines` field of `package.json`, the Dockerfile (twice) and `.github/workflows/javascript.yml` (three times); change them together.

- DuckDB 1.5 returns `TIMESTAMP` from `date_trunc('week', <date>)` where 1.4 returned `DATE`. Downstream code parsed that as local time, which moved weekly TVL labels to Sunday east of UTC. The weekly query now casts to `DATE`, with a test that runs it. The container sets `TZ=UTC`, the unit tests run in UTC, and `CLAUDE.md` records UTC as the convention.

Because the upgrade and the slot fix deploy together, a regression after the release cannot be attributed to one of them without a rollback. If one appears, pin `@duckdb/node-api` back to 1.4.2-r.1 first.

## Tests

Extend [data-limits.test.ts](../../src/lib/server/data-limits.test.ts) with mocks:

- `create()` never resolves: the caller gets a 503 at the deadline, and the log names the phase `connecting`.
- `create()` resolves after the deadline: no SQL runs, and the slot is released.
- `closeSync()` throws: the slot is still released.
- `interrupt()` throws: the caller still gets its 503.
- With four stuck holders, a new caller gets a 503 immediately and `/healthz` returns 503.

## Not doing

Each of these was in an earlier draft. None is needed to fix the bug or to identify it next time. Add one only when the new logs show a need.

- A phase-by-phase registry, JSON log format, watchdog timer, event loop and thread pool probes, parquet inode tracking and `cf-ray` plumbing. The holder's phase and age answer the question that was open on 21 December.
- A queue cap, `Retry-After` headers and a request-budget parameter threaded through every loader. Cloudflare does not cache 503s by default.
- A connection pool.
- A hand-written rate limiter. If the crawler returns, add a Cloudflare rate-limiting rule on `/vaults/*/metrics*`. [robots.txt](../../static/robots.txt) already disallows the path.
- Replacing the hand-written slot queue with a library. Its hand-off logic is correct; the bug was in the cleanup around it.
