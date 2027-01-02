# Chart pages

This document describes chart pages and chart navigation in the Trading Strategy frontend. It focuses on vault chart pages under `src/routes/vaults/`, but also notes the shared charting libraries used elsewhere.

## Vault chart pages

The vault chart pages linked from the top `Charts` menu are:

- `/vaults/compare` - user-selected vault equity curves with optional US Treasury, ETH, and BTC benchmarks.
- `/vaults/cumulative-tvl-apy` - cumulative vault TVL by annualised return, with benchmark lines.
- `/vaults/yield-risk` - vault annualised return by TVL, grouped by risk level.
- `/vaults/yield-protocol` - vault annualised return by TVL, grouped by protocol.
- `/vaults/yield-chain` - vault annualised return by TVL, grouped by chain.
- `/vaults/current-peak-tvl` - current TVL by peak TVL.
- `/vaults/core3-risk` - stablecoin vault returns and TVL by CORE3 Probability of Loss.
- `/vaults/historical-tvl-chain` - historical vault TVL grouped by chain.
- `/vaults/historical-tvl-stablecoin` - historical vault TVL grouped by stablecoin.
- `/vaults/historical-tvl-protocol` - historical vault TVL grouped by vault protocol.
- `/vaults/historical-tvl-asset-type` - historical TVL split between tokenised funds and all other vaults.
- `/vaults/stablecoin-chain-heatmap` - current stablecoin vault TVL by stablecoin and chain.

Related vault list pages also include charts:

- `/vaults/stablecoins`, `/chains`, `/protocols`, and `/curators` use `MarketSharePieChart.svelte`.
- Group detail pages use `VaultGroupMiniChart.svelte`. It shows the TVL-weighted mean and median of the vaults' annualised returns next to TVL: 3-month returns on protocol pages, 1-month on chain, curator, stablecoin and strategy pages. Both lines come from `buildProtocolMiniChartPayload()` and use the same vaults and weights; the last point uses the listing table's returns where available.
- Vault detail pages use lightweight-charts components for share price, utilisation, and benchmark series.

Vault detail pages store the selected share-price/equity-curve range in the `period`
URL parameter (`1M`, `3M`, or `Max`). Shared links and reloads restore both the chart
range and its featured performance metrics; missing or unsupported values default to `3M`.

The home page vault ecosystem chart reuses the cumulative TVL / APY ECharts renderer through `src/routes/_components/VaultEcosystemChartECharts.svelte`.

### Vault comparison

`/vaults/compare` uses the shared `Search.svelte` result presentation as an
in-page vault selector. Suggestions include the same logos, protocol and chain
context, APY, TVL, and sparkline shown by site-wide search, but exclude vaults
below $1,000 current TVL. An accepted Add action clears the query and closes
the suggestion panel.

The page defaults to Savings USDS with the T-bill, ETH, and BTC benchmarks
enabled. It supports up to eight vaults and stores the ordered selection,
benchmarks, selected chart period, and `return=net|gross` mode in URL
parameters. The `period` and `return` parameters are always explicit, including
the defaults `period=3M` and `return=net`; an intentionally empty vault
selection is preserved with `comparison=empty`. Selected vaults also appear in
the shared top-vaults table below the chart.

The URL is the authoritative comparison state. Vault, benchmark, period, and
return-mode choices are canonicalised on the server and survive reloads, so
copying the current URL recreates the same chart for another user. Net mode is
available only when every selected vault has a complete investor fee schedule;
otherwise the page selects Gross and the disabled Net control lists the blocking
vaults. Net estimates a hypothetical liquidation value after known entry,
externalised management/performance, and exit fees over the selected range.
Management fees use starting invested capital, and performance fees apply to
positive profit at each plotted point rather than reconstructing historical
crystallisation or high-water marks. Internalised management/performance fees
are already reflected in the share price and are not deducted again. Benchmark
series are unchanged by the return mode.

The T-bill line uses FRED's DGS3MO 3-month constant-maturity Treasury market
yield, quoted on an investment basis, as a cumulative-return approximation.

The chart is labelled **Returns index**. The earliest vault in the selected
period starts at 100. A vault with a shorter history joins at the highest older
vault curve that overlaps its first observation; a non-overlapping history
starts at 100. The 1M, 3M, 6M, 1Y, and Max controls drive both the visible
range and the CAGR/Since values shown on selected-vault cards. T-bill, ETH, and
BTC use fixed colours, while vaults receive stable, distinct colours for the
current selection.

## Data flow

Most vault chart pages read from the top-vaults dataset, not from page-specific backend APIs.

The common data sources are:

- `getCachedTopVaults(fetch)` from `src/lib/top-vaults/cache` for current vault metadata, TVL, returns, stablecoin flags, CORE3 data, chains, protocols, and groupings.
- `src/lib/echarts/*` helpers for server-side chart payload preparation.
- Route-local `chart-data/+server.ts` endpoints for heavier ECharts pages that need cached JSON payloads.
- Client-side `fetch()` from `+page.svelte` for pages that opt out of SSR or need lazy chart data loading.
- `+page.server.ts` for pages that can prepare their data during server rendering.
- Vault detail metrics endpoints such as `/vaults/[vault]/metrics` for time-series data.
- `/vaults/compare/chart-data` for a bounded, cached payload containing only the selected vaults. The endpoint performs
  equity alignment, four-hour/daily resampling, benchmark fetching, and benchmark indexing on the server; the browser
  receives chart-ready points rather than raw vault share-price histories.

Before this dataset reaches chart payload builders, raw USD and Kinexys accounting denominations are normalised to the single `USD (offchain)` / `usd-offchain` group. Charts must use this normalised metadata and must not add provider-specific off-chain USD series.

Current cached chart-data endpoints include:

- `core3-risk/chart-data/+server.ts`
- `historical-tvl-chain/chart-data/+server.ts`
- `historical-tvl-stablecoin/chart-data/+server.ts`
- `historical-tvl-protocol/chart-data/+server.ts`
- `historical-tvl-asset-type/chart-data/+server.ts`
- `stablecoin-chain-heatmap/chart-data/+server.ts`

These endpoints cache their derived JSON in memory and may serve Brotli-compressed responses.

Concurrent requests for the same historical TVL chart share one build. The cache
serves its last successful response during refresh and retries failed builds
after a backoff. The pages make up to three attempts on transient network failures
and HTTP 500/502/503/504 responses. Pending requests and retry delays are cancelled
when leaving the page or switching to a different payload.

The chain, stablecoin, protocol and asset type charts request
`chart-data.bin?resolution=weekly` for All-time, skipping the daily parquet query
on a cold cache. The 1y and 3m views request the combined weekly and daily payload
and reuse it when switching between those ranges. For each chart, both responses
share one warm cache for the weekly aggregation. The endpoint without a
`resolution` parameter continues to return the combined payload.

All four historical TVL charts include AMM pools by default. Clearing **Include
AMM pools with non-stablecoin exposure** adds `include-amm=0` to the page and chart
data URLs. This excludes two-asset GMX pools with at least one non-stablecoin
asset and YieldBasis crypto/crvUSD positions. Stablecoin-only, same-asset and
unclassified pools remain included. The filter uses the underlying pool assets
because the denomination is the unit in which NAV is reported. It applies to
both historical resolutions and the asset type chart's latest reported TVL.
Each inclusion state has its own cached response.

The five migrated Plotly/cumulative pages have purpose-built route-local endpoints:

- `yield-risk/chart-data/+server.ts`
- `yield-chain/chart-data/+server.ts`
- `yield-protocol/chart-data/+server.ts`
- `current-peak-tvl/chart-data/+server.ts`
- `cumulative-tvl-apy/chart-data/+server.ts`

The cached endpoints usually:

1. Read the top-vaults dataset.
2. Filter or group vaults server-side.
3. Build a typed chart payload.
4. Cache the JSON payload in process memory.
5. Serve Brotli-compressed JSON when the client accepts `br`.

The four Plotly scatter pages and the cumulative TVL/APY ECharts page fetch small route-local payloads. Their server builders apply eligibility, grouping, ordering, and cumulative calculations from the shared top-vaults cache; the browser only renders the returned points and manages presentation controls. They do not fetch the complete top-vaults export.

## Charting libraries

The frontend uses three charting approaches:

- **ECharts** for newer aggregated vault chart pages, historical TVL charts, heatmaps, CORE3 charts, market share pies, mini charts, and the home page vault ecosystem chart. The runtime is loaded through `src/lib/echarts/runtime.ts`.
- **Plotly.js** for older interactive vault scatter pages: yield/risk, yield/protocol, yield/chain, current/peak TVL, and the legacy home page reference component. Plotly is loaded dynamically from CDN through `src/lib/scatter-plot/helpers.ts`.
- **TradingView lightweight-charts** for time-series price, benchmark, utilisation, candle, and thumbnail charts. Shared wrappers live in `src/lib/charts/`, and vault-specific time-series charts live under `src/lib/top-vaults/`.

Prefer ECharts for new aggregated chart pages unless an existing page pattern strongly points elsewhere. Prefer lightweight-charts for financial time-series views where crosshair behaviour and time axes are central. Avoid adding new Plotly pages unless maintaining an existing Plotly scatter family.

## Chart types

Existing chart types include:

- Scatter plots: Plotly vault return / TVL charts and current / peak TVL charts.
- Hexbin-style binned scatter: CORE3 stablecoin returns by Probability of Loss.
- Bar charts: CORE3 stablecoin TVL by Probability of Loss band.
- Line and area charts: cumulative TVL / APY and historical grouped TVL.
- Stacked area charts: historical TVL by chain, stablecoin, and protocol.
- Heatmaps: stablecoin / chain TVL matrix.
- Pie charts: current market share by stablecoin, chain, protocol, or curator.
- Mini line charts: group-level vault TVL history with mean and median returns.
- Candlestick, baseline, area, histogram, and benchmark overlays: lightweight-charts time-series components.

### Vault group listing headers

The stablecoin, chain, protocol, curator, and tokenised-fund listing pages use
`src/routes/vaults/VaultGroupIndexHeader.svelte` for their introduction and
summary pie chart. It uses a two-column layout only above the large breakpoint
and stacks the chart below the introduction at `width <= 1024px`. This prevents
the chart's 25rem minimum width from compressing the introduction on portrait
iPads.

## Chart page navigation

Both vault chart navigation surfaces use the shared `vaultChartLinks` array in
`src/lib/top-vaults/vault-chart-links.ts`:

- `src/lib/top-vaults/VaultListingsSelector.svelte` renders the `Charts` dropdown near the vault listings navigation.
- `src/lib/scatter-plot/ScatterPlotSelector.svelte` renders the in-page `See charts:` link row.

Add new chart pages to the shared array so both menus stay in sync. The navigation integration
tests import the same array for menu contents, link counts, and active state checks.

### Tokenised funds and vaults TVL

`/vaults/historical-tvl-asset-type` reuses the historical TVL stacked area renderer, including
TVL / market share modes, all-time / 1y / 3m history, and URL-backed category selection.
Assets with the `tokenised_fund` flag belong to **Tokenised funds**; all other assets belong
to **Vaults**, including pools and unknown protocols. Both categories use the same historical
observations, blacklist/outlier exclusions, and forward filling as the chain and protocol charts,
so their sum preserves total TVL. Classification uses the current vault metadata.
The headline breakdown uses reported current NAV converted to USD and the export's timestamp.
The chart summary dates the last plotted observation instead of calling a completed weekly average
"Today". Historical NAV is also converted using the latest available denomination USD rates;
unpriced non-USD vaults are excluded. Historical exchange rates are not available in the parquet,
so these USD values are estimates at the latest rates, as stated beneath the chart.
Series colours stay attached to their categories when filtering, and short histories include the
day in axis labels to avoid repeating the same month.

## Testing

Use Playwright integration tests for chart page navigation and route rendering. The integration test harness uses a test-mode build and Vite preview; for manual development and visual checks, use `pnpm run dev` instead.

If the dev server runs from a git worktree, follow [worktree setup](../.claude/docs/worktree.md)
first so private env vars and the historical vault parquet cache are available to chart endpoints.

Useful checks:

- Run unit tests for chart payload builders, e.g. `pnpm exec vitest run src/lib/echarts/core3-risk.test.ts`.
- Run focused Playwright specs after navigation changes, e.g. `pnpm exec playwright test --config tests/integration tests/integration/vaults/charts-dropdown.test.ts`.
- Run `pnpm run build:test` before focused integration specs if `.svelte-kit-test/output/server` is missing.
- Use Playwright browser checks to verify canvas count, tooltip content, and navigation when adding a new ECharts page.
