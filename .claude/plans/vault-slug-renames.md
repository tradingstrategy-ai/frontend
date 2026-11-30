# Vault slug renames and the 2026-11-27 SEO quick fixes

## Goal

Address the three quick fixes from the 2026-11-27 Search Console check:

1. Deploy #1495 (mobile speed round 2): merged on 2026-11-25 and built as v814 on 2026-11-27, but
   on 2026-11-30 production still serves the earlier build.
2. Stop renamed vault URLs from answering 404. Seven of the ten most recently crawled 404s are
   renamed vaults, for example `/vaults/gmx-market-weth-usdc-arbitrum-0x8965…` (now
   `/vaults/gm-syrup-weth-usdc`). The 404 report holds 1,464 URLs.
3. The Search Console and Ghost actions that need a person.

Only item 2 is code. Keep it minimal: one module, one DuckDB table, one hook in the cache loader,
one in the vault page loader, and a one-off backfill script.

## Current implementation and constraints

- `src/lib/top-vaults/cache.ts`: `topVaultsCache` (`createWarmCache`) loads the top-vaults export
  through `fetchTopVaults`. Loads are single-flight and a value is published as soon as the loader
  resolves (`src/lib/server/warm-cache.ts`); the cache warmer reloads it hourly. On a cold process
  the first visitor waits for the loader.
- `src/routes/vaults/[vault=slug]/+page.server.ts`: awaits `getCachedTopVaults` first, finds the
  vault by `vault_slug`, 301s an old `<chain>-<address>` id or a bare `0x<address>`, otherwise
  `error(404, 'Vault not found')`.
- `/trading-view/vaults/<slug>` and `/trading-view/<chain>/vaults/<slug>` 301 to `/vaults/<slug>`,
  so a legacy URL of a renamed vault takes two redirects. Acceptable (Google follows up to ten);
  not changed here.
- A vault's identity is `(chain_id, address)`; `id` is `<chain_id>-<address>`. The same address can
  exist on several chains (100 addresses in the price parquet do). Slugs change when the dataset
  renames a vault (`gmx-market-…-0x<addr>` → `gm-…`) or renumbers duplicate names
  (`…-vault-3` → `…-vault-6`).
- Production mounts `data/` read-only. The only writable persistent storage is the
  `strategies-cache` volume at `/app/cache` (`docker-compose.yml`). `docker compose down -v`
  deliberately removes it. Production runs one app process.
- `@duckdb/node-api` is already a dependency. DuckDB runs on the libuv thread pool, which must not
  be blocked in the request path (2026-11-19 incident, `src/lib/server/data-limits.ts`).
- The vault price parquet (`data/cleaned-vault-prices-1h.parquet`) has `chain` (numeric id),
  `address` and the current `name` of 14,996 vaults, about three times as many as the export, but
  no name history. 5,591 of the names carry a disambiguator (`… (Base) #1279`), so they do not
  slugify to export-style slugs.
- Canonical URLs drop the query string (`src/lib/helpers/canonical.ts`).

## Implementation plan

### 1. Deploy #1495 (no code)

v814 contains #1495. A `v*` tag builds and publishes the Docker image but does not deploy it
(`.github/workflows/javascript.yml`); rolling it out on the server is a separate manual step. On
2026-11-30 `/vaults/protocols/morpho` still links `/fonts/fonts6.css`, which #1495 replaced with an
inline `<style id="font-faces">`. Roll out v814, then check that the hub HTML carries that inline
style and that `/` still answers from the Cloudflare cache.

### 2. Slug history in DuckDB

New module `src/lib/server/top-vaults/slug-history.ts`.

Storage: a DuckDB file at `TS_PRIVATE_VAULT_SLUG_DB`, default `.cache/vault-slugs.duckdb`;
`docker-compose.yml` sets `/app/cache/vault-slugs.duckdb` on the existing volume. Create the parent
directory before opening (as `page-cache.server.ts` does). One insert-only table:

```sql
CREATE TABLE IF NOT EXISTS vault_slugs (
	chain_id INTEGER NOT NULL,
	address VARCHAR NOT NULL,   -- lower case
	slug VARCHAR NOT NULL,
	PRIMARY KEY (chain_id, address, slug)
);
```

Every slug a vault has had is a row keyed by `(chain_id, address)`, so a rename is a second row for
the same vault and chains of renames (A → B → C) need nothing extra.

The module keeps the table in memory as `slug → set of vault ids` and exposes:

- `recordVaultSlugs(vaults)`:
  - Until the history is loaded: open the file, create the table, insert the committed seed
    (section 6) with `ON CONFLICT DO NOTHING`, read every row into the map, then mark the history
    as loaded. A failed or timed-out attempt leaves it unloaded and the next call tries again.
  - Once loaded, every call: compare the export with the map. Only when it contains a
    `(chain_id, address, slug)` the map lacks, insert those rows (deduplicated first, so one
    statement never carries the same key twice) in one multi-row
    `INSERT … ON CONFLICT DO NOTHING` and add them to the map.
  - So DuckDB is touched at start-up and when a vault is actually renamed or added, not on every
    hourly reload. Open with `DuckDBInstance.create(path, { threads: '1' })` (not `fromCache`) and
    close the connection and instance when the work has settled, so the file lock is released.
  - Deadline of 5 seconds, covering open, set-up and insert: on expiry interrupt the connection
    if one is already open, stop waiting, and close when the work promise settles (the pattern
    of `withDuckDbConnection`). While an earlier operation has not settled, later calls skip
    DuckDB, so a stuck operation cannot pile up behind the hourly reloads. Any error (lock, I/O,
    corrupt file) is logged with a `vault slug history` prefix and never thrown; the map keeps
    what it has and the next reload tries again.
- `findVaultBySlug(slug)`: synchronous map lookup. Returns `{ chainId, address }` when the slug has
  belonged to exactly one vault. Returns `undefined` (stays 404) when the history does not know
  the slug, when the slug has belonged to several vaults, and while the history is not loaded. A
  seed row and a recorded row for different vaults therefore disable the redirect for that slug
  instead of guessing, and a partly known history never answers.

There is no separate lazy load: the vault page loader always awaits `getCachedTopVaults`, whose
loader has run `recordVaultSlugs` at least once. If that attempt failed, old slugs answer 404 until
a later reload loads the history.

Known limit: `docker compose down -v` deletes the file. Slugs recorded since release are lost
then; the committed seed is re-imported on the next start.

### 3. Record slugs before the export is published

In `src/lib/top-vaults/cache.ts`, the loader awaits `recordVaultSlugs(data.vaults)` after
`fetchTopVaults` succeeds and before returning, so the map never lags the published export. With
the 5-second deadline it adds at most that to a cold start, and nothing to requests otherwise. If
it fails, the export is published anyway; a slug renamed in that export answers 404 until a later
reload succeeds (every old slug does, if the history itself has not loaded yet).

### 4. Redirect in the vault page loader

In `src/routes/vaults/[vault=slug]/+page.server.ts`, before `error(404)`. The decision is a pure
function (`resolveLegacyVaultSlug(slug, vaults, findVaultBySlug)`) so it can be unit tested:

1. `findVaultBySlug(slug)` returns a vault that is in the current export → **301** to its page
   (`resolveVaultDetails`).
2. It returns a vault that is not in the export → **302** to
   `/vaults?vault-not-found=<slug>` (URL-encoded). 302 (decided) because vaults drift in and out
   of the export. Google will treat this as a soft 404, so these URLs stay in the 404 report; the
   gain is the visitor message. The parameterised URLs are not separate pages for search: the
   canonical of `/vaults` drops the query string.
3. Otherwise `error(404)` as now.

The redirects therefore exist only for slugs the history or seed knows; an unknown slug stays a
plain 404, so junk URLs are not redirected. The address at the end of an old slug
(`…-arbitrum-0x8965…`) is not resolved at request time (decided): without the history it can match
a vault with the same address on another chain. Such slugs are resolved once, by the backfill.

### 5. Message on the vaults landing page

`src/routes/vaults/+page.svelte`: when the `vault-not-found` parameter is present, show an `Alert`
above the listing: "The vault with this slug is no longer found: `<slug>`." The server loader
(`src/routes/vaults/+page.server.ts`) reads the parameter and passes the message state in `data`,
through one helper with two rules for crafted links:

- No message when a vault in the current export has that slug, so a link cannot claim that a
  listed vault is gone. The check runs against the whole export (`getCachedTopVaults`), not the
  first listing page that `loadVaultListing` returns.
- The slug is shown only when it matches the slug route pattern (`src/params/slug.ts`,
  `/^[a-z0-9_-]+$/`) and is at most 200 characters; otherwise the sentence appears without it, so
  a link cannot put arbitrary text on the page (Svelte already escapes it as text).

### 6. Backfill old slugs (one-off script)

The history starts empty, so renames before release are unknown. `scripts/backfill-vault-slugs.mjs`
builds a seed from the SEO reports and the production data. It has no API code; its inputs are
files:

- `pnpm --silent run seo:search-console pages --json --page-regex '/vaults' --start <16 months ago> --end <today>`
  saved to a file (Google omits low-traffic rows, so this is best available coverage);
- the "Not found (404)" CSV exported from the Search Console UI (up to 1,000 examples);
- the current top-vaults export, saved from R2 (the pattern in `scripts/check-connectivity.mjs`);
- `data/cleaned-vault-prices-1h.parquet` for the `(chain, address)` of vaults that left the export.

Steps:

1. Collect every old slug from `/vaults/<slug>`, `/trading-view/vaults/<slug>` and
   `/trading-view/<chain>/vaults/<slug>` paths (the last form also gives the chain, and sometimes
   `?a=<address>`) that is not a current slug.
2. Resolve each to `(chain_id, address)` by address only: an address from `?a=` or a
   `-0x<address>` suffix, with the chain from the URL or the chain name in the slug, and only
   when exactly one known vault matches. A chain slug can stand for several chain ids
   (`getChainsBySlug`: `hyperliquid` is both 999 and 9999), so match within all of them.
3. Add the resolved rows to `src/lib/top-vaults/vault-slug-seed.json`
   (`[{ slug, chain_id, address }]`), keeping the rows already there, and print the counts and the
   unresolved slugs.

A slug without an address is never seeded automatically. A name proves nothing about who owned a
slug: of two vaults once named alike, the one that kept the name may hold the `-2` slug while the
old plain slug belonged to the other. For an unresolved slug equal to the slugified `name`
(`src/lib/helpers/slugify.ts`) of exactly one vault in the current export, the script prints that
vault as a candidate; a person who has confirmed it adds the row by hand, and a rerun keeps it.
The helper is the frontend's slug rule, which may differ from the export's, so the candidate list
is a hint and can miss some.

The seed is committed for review and extended when a later 404 report shows new slugs. Renumbered
duplicates (`…-vault-3` → `…-vault-6`) that predate the history stay 404; recovering them from
older exports is out of scope.

### 7. Search Console and Ghost (no code; needs a person)

- Now: "Validate fix" on the Server error (5xx) group (all examples answer 200 or 301), and
  "Request indexing" for `/vaults/stablecoins/usdc` (last crawl 2026-08-10).
- After v814 is live: "Validate fix" on the mobile LCP issue.
- Ghost: link `/blog/hyperliquid-vault-of-vaults` to `/vaults/protocols/hyperliquid`, and the
  February 2026 stablecoin post to `/vaults/stablecoins` and `/vaults/stablecoins/usdc`.

## Tests

- Unit, `slug-history.test.ts` (temp-dir DuckDB file, module state reset between tests): records
  slugs; finds an old slug after a rename; a slug that has belonged to two vaults returns nothing;
  history survives reopening the file; an unchanged export does not open the file again; an
  unwritable path logs and does not throw; after a failed first call a later call loads the file
  and an old slug from it resolves; a call made while an earlier one has not settled does not
  start a second operation.
- Unit, `resolveLegacyVaultSlug`, asserting status and location: rename → 301 to the current
  vault; vault gone → 302 to `/vaults?vault-not-found=<slug>`; unknown slug, also one ending in
  an address → no match.
- Unit, backfill resolution: address suffix with a chain name; an address on both `hyperliquid`
  chains → unresolved; an address on two chains without a chain name → unresolved; `?a=` with a
  chain-scoped URL; a name-only match printed as a candidate and not seeded; existing seed rows
  kept.
- Unit, the message helper: a valid slug is shown; a value with other characters or over 200
  characters shows the sentence without it; the slug of a vault in the export gives no message.
- Integration (`tests/integration/vaults/`): `/vaults?vault-not-found=old-vault` shows the message
  with the slug; an unknown slug still answers 404. The redirects are covered by the unit tests:
  the mock export has no renamed or removed vault.
- Test wiring: `.env.test` sets `TS_PRIVATE_VAULT_SLUG_DB=.cache/vault-slugs-test.duckdb` and
  `webServerConfig` (`tests/helpers.ts`) deletes the file and its `.wal` at start, as it does for
  the strategies cache. The existing unit tests that touch the top-vaults cache
  (`page-cache.server.test.ts`, `vault-search.server.test.ts`) mock `$lib/top-vaults/cache`, so
  none of them opens the default file.

## Documentation

- `docs/vault-data-source.md`: a short "Slug history" section (table, file location, what
  redirects where, the backfill script, the `down -v` limit).

## Acceptance criteria

- `/vaults/gmx-market-weth-usdc-arbitrum-0x8965e821c7c8c09c6eb3cb9ccf7eb6f386441ea2` (in the seed)
  301s to `/vaults/gm-syrup-weth-usdc`; its `/trading-view/vaults/…` form reaches it in two 301s.
- After an export renames a vault, its old slug 301s to the new one, also after a process restart.
- A known slug whose vault left the export 302s to `/vaults?vault-not-found=<slug>`, which shows
  the message with the slug.
- The backfill seeds old slugs by address only; the others are listed, with name matches marked
  as candidates for a person to confirm.
- No redirect added here points to a different vault: a slug that has belonged to several vaults
  stays 404.
- A DuckDB failure never turns a page into a 500, and no DuckDB call runs while serving a page
  except inside the cold-start top-vaults load, bounded at 5 seconds.

## Accepted limits

- Renumbered duplicates from before the history exists stay 404 (no recovery from old exports).
- `docker compose down -v` deletes the recorded history; the committed seed is re-imported on the
  next start.
- A browser that cached a 301 for a slug later reused by another vault keeps going to the old
  vault; the existing id and address redirects share this edge case.
- Uppercase legacy slugs do not match the slug route and stay 404.
- An old slug that is in no Search Console report is not in the seed and stays 404, even when it
  ends in the vault's address.
- The existing address redirects (`/vaults/0x<address>` and `?a=` on
  `/trading-view/<chain>/vaults/<slug>`) keep taking the first vault with that address on any
  chain; they are not changed here.
