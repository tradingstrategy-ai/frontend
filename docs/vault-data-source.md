# Vault data sources

The frontend reads two server-side vault datasets and one external reference rate. The vault datasets are produced by the backend pipeline and stored in a private Cloudflare R2 bucket. The browser never reads the private R2 source directly.

## Datasets

| Dataset              | Source                                | Local cache path                          | Used by                                                  |
| -------------------- | ------------------------------------- | ----------------------------------------- | -------------------------------------------------------- |
| Top vaults JSON      | R2: `top_vaults_by_chain.json`        | In-memory (1-hour TTL)                    | Vault pages, strategy metadata, search, and summaries    |
| Vault prices parquet | R2: `cleaned-vault-prices-1h.parquet` | `data/cleaned-vault-prices-1h.parquet`    | Share price chart, TVL charts, historical TVL aggregates |
| Treasury benchmark   | FRED CSV: `DGS3MO` series             | `~/.cache/ts-frontend/fred-DGS3MO-*.json` | US 3M Treasury benchmark line on non-perp vault charts   |

## Configuration

### Recommended: private R2 bucket credentials

Set these four variables in `.env.local`. This is the canonical access method — both datasets are served from the same bucket.

```env
TS_PRIVATE_R2_ACCOUNT_ID="<cloudflare-account-id>"
TS_PRIVATE_R2_ACCESS_KEY_ID="<r2-access-key>"
TS_PRIVATE_R2_SECRET_ACCESS_KEY="<r2-secret-key>"
TS_PRIVATE_R2_BUCKET_NAME="vaults-pro-data"
```

The R2 client (`src/lib/r2/client.ts`) uses the S3-compatible API via `@aws-sdk/client-s3`.

### Fallback: direct URLs

If R2 credentials are unavailable, each dataset can be configured with a direct URL independently:

| Variable                              | Dataset              | Notes                          |
| ------------------------------------- | -------------------- | ------------------------------ |
| `TS_PRIVATE_TOP_VAULTS_URL`           | Top vaults JSON      | Used when R2 is not configured |
| `TS_PRIVATE_VAULT_PRICES_PARQUET_URL` | Vault prices parquet | Used when R2 is not configured |

## How each dataset is fetched

### Top vaults JSON

**Code:** `src/lib/top-vaults/server-config.ts` → `fetchTopVaultsRaw()`

1. If R2 is configured → fetch via `getR2Object('top_vaults_by_chain.json')`
2. If R2 fails or is not configured → fall back to `TS_PRIVATE_TOP_VAULTS_URL`
3. If neither is available → throws error

The server parses, validates, normalises, and caches the response in memory via `src/lib/top-vaults/cache.ts`, a warm cache (`src/lib/server/warm-cache.ts`). The background cache warmer reloads it hourly; visitors are served the current copy meanwhile and only wait on a cold process. A failed reload keeps the previous copy. See "Background cache warmer" in `docs/cache-invalidation.md`.

#### Lagoon vault status

Vault detail pages display yellow warnings for `unlisted` and `deposits_closed` and a red warning for `paused`. The page reads `flags` on Lagoon vaults and entries with `source: lagoon` in `other_data.vault_display_flags`, showing each status once. A replayed low-TVL record can carry missing or older reasons, so pause and closure flags take precedence in the corresponding transaction status labels.

#### Curator crypto vaults

Curator BTC and ETH tables read `crypto-vault-metadata.json` server-side from the
private `vaults-pro-data` R2 bucket using the existing credentials. Set
`TS_PRIVATE_CRYPTO_VAULT_R2_BUCKET_NAME` to override the bucket, or set
`TS_PRIVATE_CRYPTO_VAULT_METADATA_URL` to use a direct source URL. The server
caches the export for one hour and retains the previous copy if a refresh fails.

Tables use the export's denomination family and native returns. USD TVL uses
the token's USD rate when available, with the latest canonical underlying USD
rate in the export as a fallback. The browser receives projected curator rows
and summary metrics through the same listing pipeline as the stablecoin table.

#### Vault categories

The top-vaults export includes a top-level `categories` record keyed by source strategy tags such as `directional_trading`. Each category provides a label, Markdown description, reported aggregate TVL, vault count, and 30-day average APY. Individual vault membership is stored in the optional `strategy_tags` array.

The frontend exposes strategy categories at `/vaults/strategies`. Public URLs convert source underscores to dashes, for example `/vaults/strategies/directional-trading`; underscore URLs permanently redirect to the canonical dash URL. Former `/vaults/categories` URLs redirect to the strategy route. Category metrics remain source-provided because categories can overlap, while the listing rows are filtered from `strategy_tags`.

On a vault detail page, the metadata row links registered strategy categories using their display labels. The **Technical details** table also exposes the raw `strategy_tags` values unchanged, so source tag names remain inspectable.

#### Browser delivery

The complete `TopVaults` export stays in server memory for normal application pages. A server load does not by itself prevent exposure: SvelteKit serialises everything it returns as page data, so loaders must explicitly project the cached export into the response needed by the browser.

Current browser-facing projections are:

- Vault listings return at most 75 initial rows and up to 50 rows per continuation request, projected to `VaultListingRow` (see `docs/vault-listings.md`), not full records.
- Vault detail pages return one matched full record and only its related metadata.
- Strategy position pages return only records matching the requested vault IDs or chain/address pairs.
- `/trading-view/[chain]` returns a vault count, latest block, and latest update time calculated across the chain IDs represented by the route slug.
- Group, index, search, and chart routes return calculated rows, suggestions, points, or series.

The following chart endpoints return only the points, grouping, labels, and links needed to render their chart:

- `/vaults/yield-risk/chart-data`
- `/vaults/yield-chain/chart-data`
- `/vaults/yield-protocol/chart-data`
- `/vaults/current-peak-tvl/chart-data`
- `/vaults/cumulative-tvl-apy/chart-data`

The public `/top-vaults/chart-data` endpoint remains for the landing-page chart, diagnostics, and the server-side pricing fallback. It contains every vault but only the `SlimVaultInfo` fields. The legacy unrestricted complete-export endpoint has been removed.

#### Off-chain USD denomination

The frontend presents every raw `USD` accounting denomination as `USD (offchain)` with the `usd-offchain` slug. This includes Kinexys vaults, whose source data can instead expose a USDC settlement-token address. The normalisation happens in `src/lib/top-vaults/client.ts` before any server page, listing, or chart builder consumes the dataset. Despite the historical filename, this module is server-only because its dependency chain reads private runtime configuration. It groups all off-chain USD accounting balances together and prevents them from being presented as an on-chain stablecoin token.

#### Unknown protocol identity

The source export has used several values when it cannot identify a vault's underlying protocol: empty fields, angle-bracket placeholders, the literal `Unknown`, and generic or legacy slugs such as `erc-4626`. The frontend does not interpret these as evidence that a known protocol is unsupported. It classifies them as unidentified source records.

`isUnknownVaultProtocol()` is the single classification path for both full vault records and slug-only consumers such as protocol-logo lookup. An explicit unknown value in either source field takes precedence, while a blank slug does not erase a recognised protocol name. During `fetchTopVaults()`, `normaliseVaultProtocol()` rewrites every recognised variant to the display name `Unknown vault protocol` and the canonical slug `unknown`. All page loaders, filters, charts, search results, metadata requests, and detail-page links therefore consume the same identity. Previously published routes using a recognised legacy placeholder slug permanently redirect to `/vaults/protocols/unknown`.

#### Whitelist status

Each vault may include a `whitelist` object that records whether deposits are publicly available:

| Status           | Meaning in the frontend                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `whitelisted`    | The depositor needs permission. The vault is labelled **Private** and the detail page warns that it does not accept public deposits. |
| `permissionless` | The vault accepts public deposits.                                                                                                   |
| `unknown`        | The source could not determine the deposit-permission status.                                                                        |

The frontend treats unrecognised source values as `unknown`, and preserves optional `whitelist.notes` in the vault's Technical details table.

#### Deposit availability and capacity

`deposit_closed_reason` is the source of truth for whether deposits may be unavailable. The listing and vault detail page show the source message in Technical details. For a compact status label, the frontend displays **Capped** only when the reason contains a case-insensitive `deposit cap ... reached` confirmation. This recognises the current standard and Upshift forms:

- `Max deposit cap reached (maxDeposit=0)`; or
- the equivalent Upshift wording, `depositCap() has been reached`.

Other reasons, including high utilisation or permissioning, remain their source-provided status rather than being inferred as a cap.

#### Return and fee calculations

Vault period metrics provide gross and net absolute returns alongside their annualised equivalents. The frontend treats raw period returns as authoritative and only derives an absolute return from CAGR when the raw value is unavailable. Derived values use the backend's 365.25-day year convention.

The fee fields have distinct presentation and calculation roles:

| Field        | Meaning                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| `gross_fees` | The disclosed fee schedule before protocol revenue share, including fees already embedded in the share price. |
| `net_fees`   | The investor fee schedule after protocol revenue share, used by the backend when calculating net returns.     |

For `internalised_minting` and `internalised_skimming` vaults, management and performance fees are already reflected in share-price returns. The frontend displays their disclosed percentage as **Internalised in share price** and does not invent or deduct a second dollar amount. An exact internalised fee amount cannot be reconstructed from a post-fee share price because crystallisation timing, dilution, and high-water marks are not available in the frontend dataset.

The vault return example presents the backend calculation order:

1. Deduct the deposit fee from capital in.
2. Apply the gross period return to capital invested.
3. Deduct externalised management fees, prorated using 365.25 days per year.
4. Deduct externalised performance fees from positive profit after management fees.
5. Deduct the withdrawal fee from the pre-withdrawal balance.

The gross return in the backend dataset means the share-price return before external fee adjustments. For an internalised vault, that share price already reflects internalised management and performance fees. The percentage remains labelled gross to match the backend field, and the tooltip states this explicitly.

Capital out and displayed net returns use the backend's net period return as the source of truth. Fee amounts are itemised from the corresponding fee rates and calculation bases; internalised fees remain percentage-only disclosures. The calculation is covered by tests for deposit fees, externalised management and performance fees, internalised fees, and withdrawal fees.

The multi-vault comparison chart derives its Net curve in the browser because the parquet contains only share-price history, not historical investor balances or fee crystallisation events. It treats the first visible value as starting capital, deducts entry fees, accrues externalised management fees against that fixed invested capital, applies externalised performance fees to positive profit after management fees at each point, and deducts exit fees at the final visible point. The balance is floored at zero. Entry and exit deductions are plotted as boundary dips. This is a hypothetical point-in-time liquidation value, not an exact reconstruction of high-water marks, evolving assets under management, or past crystallisation events. Internalised management and performance fees are not deducted again because they are already reflected in the share price.

#### Detail-page risk summaries

The vault detail page's **Other metrics** card shows the resolved CORE3 protocol rating as **CORE3 risk** when it is available. CORE3 uses credit-style labels from AA (lowest Probability of Loss) to D (highest). Without a CORE3 rating, the card falls back to the frontend's protocol technical-risk classification.

The full CORE3 card remains below the vault-information cards. Transaction availability is shown after it so restrictions and their corresponding risk context remain together.

Xerberus risk scores were removed in December 2026 after Xerberus discontinued its public API. The data pipeline no longer exports the per-vault `xerberus` field or the top-level `xerberus_protocols` and `xerberus_stats` keys, and the frontend schema strips the field from older exports.

### Vault prices parquet

**Code:** `src/lib/top-vaults/vault-prices-parquet.ts` → `ensureVaultPricesParquet()`

1. If the local file (`data/cleaned-vault-prices-1h.parquet`) exists, it is returned straight away. When it is more than 1 hour old, a refresh starts in the background; the request does not wait for it.
2. A refresh resolves a remote source:
   - `TS_PRIVATE_VAULT_PRICES_PARQUET_URL` if set (takes precedence — also used by tests to inject a mock)
   - Otherwise R2 if credentials are configured
3. If the file is missing, the request waits for the download for at most 90 seconds (`DATA_TIMEOUT_MS`) and then gets a 503; the download carries on for later requests. If neither URL nor R2 is available, it throws.
4. Nothing is refreshed when the `data/` directory is not writable. Production mounts it read-only (`docker-compose.yml`) and keeps the file current from the host.
5. Change detection uses ETag / Last-Modified / Content-Length from HEAD requests (URL path) or HeadObject (R2 path)
6. Downloads are atomic (write to temp file, then rename)
7. Concurrent callers share a single in-flight refresh

R2 downloads stream the object body via the AWS SDK (`getR2Object`) and pipe it to disk using Node.js `stream.pipeline`. The R2 client has a 90-second connection timeout and a 90-second socket idle timeout, and HeadObject is aborted after 90 seconds. URL downloads use `fetch` with a 5-minute timeout, URL HEAD requests 90 seconds.

#### Query limits

`withDuckDbConnection()` in `src/lib/server/data-limits.ts` runs every DuckDB query against the parquet (vault metrics, hub mini charts, historical TVL, vault comparison). At most 4 queries run at once, and each has a 90-second deadline that covers waiting for a slot, connecting and the query. A query that misses it is interrupted, and the endpoint answers 503. Its slot is released only when the query has really stopped.

Each slot holder is tracked with its phase (`connecting` or `querying`) and age. The log line of a caller that times out waiting for a slot lists the holders. A holder still running 90 seconds after its deadline counts as stuck. When every slot is stuck, new queries get a 503 at once. `/healthz` runs no query and answers 503 when all but one slot are stuck, so the Compose health check and autoheal restart the container. The same endpoint fails when the thread pool is starved. On 2026-12-21 all four slots stayed held for five hours with no log line and a healthy container; see `.claude/plans/duckdb-query-slot-recovery.md`.

DuckDB's Node bindings run on the libuv thread pool, which file-system calls, DNS lookups, static file serving and sharp image work share (see `docs/server-threadpool.md`). On 2026-11-19, when the pool had eight threads, work that never finished held all of them: every chart endpoint and every static file that missed the Cloudflare cache returned 504, and the glossary 404'd because its server-side `fetch` could not resolve DNS. SSR pages without file-system work still rendered.

`/vaults/<id>/metrics` answers within 15 seconds, below the reverse proxy's 20-second limit: a slower query gets a 503 while it carries on and fills the cache, and the vault price chart retries once. The endpoint is cached in memory for 1 hour (the 100 most recently loaded vaults, concurrent requests share one query), is sent with `Cache-Control: public, max-age=3600`, and is disallowed in `robots.txt`.

### Treasury benchmark (FRED DGS3MO)

**Code:** `src/routes/vaults/treasury-benchmark/+server.ts` (server proxy) and `src/lib/top-vaults/treasury-benchmark.ts` (client fetcher)

The US 3-month constant-maturity Treasury market yield is used as a reference benchmark on non-perpetual-futures vault charts. DGS3MO is quoted on an investment basis, which is compatible with the benchmark's cumulative-return approximation. FRED blocks browser CORS and rate-limits aggressively, so the data is proxied through a server endpoint.

**Server endpoint** (`/vaults/treasury-benchmark?cosd=YYYY-MM-DD&coed=YYYY-MM-DD`):

1. Validates and clamps date range (rejects future `cosd`, clamps to DGS3MO series bounds)
2. Checks file cache at `~/.cache/ts-frontend/fred-DGS3MO-{cosd}-{coed}.json` (24h TTL)
3. If stale or missing → fetches from `https://fred.stlouisfed.org/graph/fredgraph.csv`
4. On fetch failure → returns stale cache if available, otherwise 502
5. Uses User-Agent rotation (FRED blocks bare Node.js requests)

**Client module** (`treasury-benchmark.ts`):

- `fetchTreasuryBenchmarkSeries()` — fetches from the proxy with 7-day seed window for weekend starts
- `ratesToCumulativeReturn()` — converts daily annual yields to a cumulative price line using time-correct compounding: `value = prevValue * (1 + rate/100) ^ (elapsedMs / YEAR_MS)`
- Outputs interval-aligned points (4h for 1M view, 1d for 3M/Max) with `customValues` metadata for tooltip display

**Shared helpers** (`src/lib/fred-helpers.ts` — server-only):

- `randomUserAgent()` — Firefox UA rotation for FRED requests
- `isValidDateString()` — strict YYYY-MM-DD validation with round-trip check
- `readJsonFileCache()` / `writeJsonFileCache()` / `isCacheFresh()` — generic file cache with injectable `cacheDir` for testing

**Vault price-chart benchmark classification** (`src/lib/top-vaults/vault-price-benchmarks.ts`):

- Perpetual futures vaults show BTC/ETH benchmarks (via Coinbase API)
- Crypto-exposed GMX pools show BTC/ETH benchmarks, except GM BTC and ETH pools, which show their respective market benchmark only
- Stable-stable GMX GM swap pools show the US 3M T-bill benchmark
- All remaining vaults show the US 3M T-bill benchmark
- Perpetual futures detection: `perp_dex_trading_vault` flag first, then chain_id fallback (9999 HyperCore, 325 GRVT, 9998 Lighter, 9997 Hibachi)
- HyperEVM (chain_id 999) is intentionally excluded — it hosts DeFi/lending vaults

### Datasets download endpoint

**Code:** `src/routes/vaults/datasets/download/[datasetId]/+server.ts`

This authenticated download endpoint proxies requests through a separate Vault API service (`TS_PUBLIC_VAULT_API_URL`), not through R2 or the local cache. It requires an API key and intentionally streams the complete licensed dataset as a file download.

The readiness route is `GET /vaults/datasets/download/vault-scan-manifest?api-key=…`.
It maps to the Worker's `/files/vault-scan-manifest.json`, alongside the existing
`vault-prices` route mapping to `/files/cleaned-vault-prices-1h.parquet`. The Worker
must serve both objects from the same private bucket and publication prefix
(normally `vaults-pro-data` with an empty prefix). These downloads use the caller's
API key as a Worker bearer token, not the frontend's private R2 credentials. Never
log or paste a credential-bearing request URL.

Every dataset download sends `Cache-Control: no-cache` upstream, and successful
responses have `Cache-Control: private, no-store`. The proxy passes the storage
`ETag` through unchanged and streams the body. It does not use the chart's one-hour
cache, calculate indicators, or parse/validate the receipt. Worker and CDN rules
must also honour this uncached delivery; the proxy headers alone cannot guarantee
that a misconfigured upstream cache is fresh.

The eth-defi scanner publishes the manifest **after** its cleaned price upload.
The v1 receipt contains `schema_version`, `published_at`, `price_file.key`,
`price_file.etag` and `chains` keyed by numeric chain-ID strings (`9999` is HyperCore,
not HyperEVM's `999`). Each chain has `name`,
`last_successful_price_scan_ended_at` and `last_candle_at`; timestamps are UTC strings
ending in `Z`, with unknown chain timestamps represented by `null`.
The candle timestamp is the latest observation, **not** proof that every vault has
complete daily candles. Four-hour observations and gaps are expected.

The trading-strategy client validates these fields and compares the manifest's
unquoted `price_file.etag` with the price download's quoted HTTP ETag. The manifest
response's own ETag identifies the JSON object, not the price object. A publication
between the two requests can produce a mismatch; the consumer must retry without
using the unverified price file. The frontend deliberately leaves this policy to
the consumer. The producer and consumer schemas are documented in
`eth_defi/vault/scan_manifest.py` and `tradingstrategy/vault_scan_manifest.py`.

Missing API keys return 401; rejected Worker credentials return 403; unknown dataset
IDs return 404. Other Worker errors (including a missing R2 object) return 502.
Before enabling manifest-gated trading, deploy the producer and this route, then
verify the real Worker bucket binding, cache behaviour and price ETag agreement.
The mocked endpoint tests do not establish that production deployment is ready.

The datasets listing page (`src/routes/vaults/datasets/+page.server.ts`) reads top-vault file metadata from R2 or the configured private URL fallback. Historical parquet file metadata is available only through R2. The actual downloads use the separate Vault API in both cases.

## Data flow diagram

```
R2 bucket (vaults-pro-data)
├── top_vaults_by_chain.json
│   └─→ server-config.ts (R2 SDK, URL fallback)
│       ─→ client.ts (presentation normalisation) ─→ cache.ts (1-hour in-memory) ─→ page loaders
│
└── cleaned-vault-prices-1h.parquet
    └─→ vault-prices-parquet.ts (URL if set, else R2 SDK)
        ─→ local file cache (1h TTL)
        ├─→ /vaults/[vault]/metrics endpoint (DuckDB query)
        └─→ historical-tvl-server.ts (DuckDB aggregate)

FRED (fred.stlouisfed.org)
└── DGS3MO (3-month Treasury market yield, investment basis)
    └─→ /vaults/treasury-benchmark endpoint (server proxy)
        ─→ file cache (~/.cache/ts-frontend/, 24h TTL)
        └─→ TreasuryBenchmarkSeries.svelte (client component)
            ─→ ratesToCumulativeReturn() ─→ chart line overlay
```

## Consumers

| Consumer                           | Dataset              | Code path                                                       |
| ---------------------------------- | -------------------- | --------------------------------------------------------------- |
| Vault detail page (server load)    | Top vaults JSON      | `+page.server.ts` → `getCachedTopVaults()`                      |
| Landing page (server load)         | Top vaults JSON      | `+page.server.ts` → `getCachedTopVaults()`                      |
| Chain overview summary             | Top vaults JSON      | `trading-view/[chain]/+page.server.ts` → calculated scalars     |
| Strategy vault metadata            | Top vaults JSON      | Server loads or `/strategies/position-vault-data` matches       |
| Vault price chart (client fetch)   | Parquet              | `/vaults/[vault]/metrics` → `ensureVaultPricesParquet()`        |
| Historical TVL charts (server)     | Parquet              | `historical-tvl-server.ts` → `ensureVaultPricesParquet()`       |
| T-bill benchmark (other vaults)    | FRED DGS3MO          | `TreasuryBenchmarkSeries.svelte` → `/vaults/treasury-benchmark` |
| BTC/ETH benchmarks (perps and GMX) | Coinbase API         | `CoinbaseBenchmarkSeries.svelte` → `coinbase.ts`                |
| Datasets listing page              | Both (metadata only) | `headTopVaults()` + `headVaultPrices()`                         |
| Datasets download                  | Both (proxied)       | `/datasets/download/[datasetId]` via Vault API                  |

## Known issues

1. Dataset metadata availability differs from download availability. The listing may omit file size or modification time when the corresponding private metadata source is unavailable, while authenticated downloads can still work through the Vault API.

## Local development

For local development, ensure R2 credentials are set in `.env.local`. All data sources will work automatically:

- Top vaults JSON is fetched on first page load and cached in memory for 1 hour
- Vault prices parquet (~260 MB) is downloaded on first metrics request and cached locally; once it is more than an hour old, it is refreshed in the background
- Treasury benchmark data is fetched from FRED on demand (no credentials needed) and cached for 24 hours

When developing from a git worktree, `.env.local` and `data/` are ignored local files and are not
created automatically. Symlink or copy them from the main checkout before starting the dev server;
see [worktree setup](../.claude/docs/worktree.md).
