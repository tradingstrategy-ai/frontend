# Fix the defi-ecosystem-vault strategy pages

Written 2026-12-30. Covers this repository and `trade-executor`.

## Problem

`https://tradingstrategy.ai/strategies/defi-ecosystem-vault` loads its overview, but every page that
needs the executor's `/state` fails. `master-vault` and `hyper-ai` work. Observed on 2026-12-30:

| Page or data                               | Result                 |
| ------------------------------------------ | ---------------------- |
| `open-positions`, `closed-positions` data  | HTTP 500               |
| `performance`                              | HTTP 503               |
| Position counts in the strategy menu       | `-`                    |
| `/avatars/defi-ecosystem-vault.{webp,svg}` | HTTP 404, broken image |

`getStrategyState()` parses the whole state with `stateSchema`, so one invalid value rejects all of
it. Running that schema on the live states gave 66 issues for `defi-ecosystem-vault` and none for
`master-vault`, `hyper-ai`, `lix` and `lighter-ai`. The 66 issues have three causes:

1. **Position kind.** The vault moves USDC between chains with Circle CCTP and records each transfer
   as a position with `pair.kind` = `cctp_bridge`, which `tradingPairKind` does not list.
2. **Lighter pool identifiers.** A Lighter pool has no EVM address. The executor stores
   `lighter-pool-281474976552443` in `pair.pool_address` and `pair.base.address`; the schema requires
   `0x` hex.
3. **Transaction hash without `0x`.** Trades 63 and 112 have recovered payout transactions whose
   `tx_hash` is bare hex. `settlement_retry.py` in `trade-executor` writes `HexBytes.hex()`, which has
   no prefix since hexbytes 1.0.

Accepting all three in a scratch copy made all five states parse.

A fourth fault is hidden behind the parse failure. The trade page and the frozen-position alert build
explorer links from the strategy's own chain. This vault's home chain is Arbitrum, but 109 of its 163
transactions are on Ethereum (60), HyperEVM (46) and Monad (3). They would be labelled Arbitrum and
link to Arbiscan pages that do not exist.

## Changes in frontend

Branch `fix/defi-ecosystem-vault-pages`.

1. `src/lib/trade-executor/schemas/identifier.ts`
   - Add `cctp_bridge` to `tradingPairKind`.
   - Parse `assetIdentifierSchema.address` and `tradingPairIdentifierSchema.pool_address` as either
     `0x` hex or one of the synthetic vault identifiers the executor accepts. The existing
     `vaultAddress` schema is too loose: it takes almost any non-empty string. Leave
     `exchange_address` as hex: no state needs more.
   - `getTokenLabel()` and `isBridgedUSDC()` only compare strings, so widen their address argument to
     `string` instead of casting.
2. `src/lib/trade-executor/schemas/blockchain-transaction.ts`
   - Accept `tx_hash` with or without `0x` and normalise it to the prefixed form, keeping the
     `0x${string}` type, so explorer links work. The saved state keeps the bare hashes after the
     executor is fixed, so this stays.
3. `src/lib/trade-executor/models/trading-pair-info.ts`
   - Label `cctp_bridge` as `CCTP bridge`, and use `USDC on Ethereum` as its symbol, from the base
     asset's chain. Without this it reads `USDC-USDC undefined`.
   - In `models/trade-info.ts`, label bridge trades `Bridge out` and `Bridge back`, the terms
     `get_action_verb()` uses in the executor, instead of `Buy` and `Sell`.
4. Explorer links use the transaction's own chain, falling back to the strategy chain only when the
   transaction has no `chain_id`:
   - `TransactionTable.svelte` (chain name and link),
   - the failed-trade alert on the trade page,
   - the frozen-position alert on the position page (`freezeReason.chainId` already exists).

   Name chains with `getChainDisplayName()`, so 999 reads HyperEVM. A transaction without a hash is
   shown without a link. The position page's "View vault on Hyperliquid" button has the same fault:
   it tests the strategy's chain, so it must test the position's chain.

5. `static/avatars/defi-ecosystem-vault.svg` and `.webp`, following `docs/theme.md`: a vault mark for
   an ecosystem of vaults, with a small badge for allocation across chains.
6. Tests
   - Unit: schema cases for the three causes, including rejected values (unknown kind, non-hex hash);
     pair label and symbol; the transaction chain helper.
   - Integration: a small `defi-ecosystem-vault` fixture reduced from live state with bridge, Lighter
     pool and recovered-payout positions, registered in `.env.test` with its `live` and `archived`
     tags. Check the menu counts, the open and closed positions pages, the performance page, and the
     explorer links of a trade with transactions on two chains.

## Change in trade-executor

Branch `fix/recovered-claim-tx-hash-prefix`.

- `_create_recovered_claim_transaction()` in `tradeexecutor/ethereum/vault/settlement_retry.py`:
  store `hexbytes_to_hex_str(tx_hash)`, the helper that `tx.py` and `execution.py` already use for
  the same field.
- Assert the exact prefixed hash in `test_vault_settlement_retry_recovers_operator_direct_payout`,
  which runs the real function.

No state migration. Settlement retries convert the saved hash to bytes before using it, so both forms
behave the same. `Portfolio.get_trade_by_tx_hash()` compares strings exactly, but nothing in the
repository calls it. Two old hashes do not justify a production state write, and the frontend accepts
them.

## Out of scope

- **Public listing.** The strategy stays `archived` and out of `activeExecutors` until the owner
  decides to list it. That only keeps it off the default strategies list: it is also tagged `live`, so
  visitors can find it with the Archived filter, and its detail page is public by URL.
- **Backtest page.** The executor serves no backtest report for this strategy.
- **Tolerating unknown position kinds.** A new kind needs a label and a decision about its links, so
  the schema should keep failing in tests rather than showing a half-described position.
- **Position snapshot page.** `snapshot/+page.ts` requests DEX candles for every kind except credit.
  That already fails for vault positions of all strategies, and no page links to it.
- **Live deployment.** Merging deploys neither repository.

## Order

The two pull requests are independent and can merge in either order. The website is fixed by the
frontend release alone; the executor change stops new bare hashes being saved.

## Checks

- Frontend: focused unit tests, `pnpm run check`, `pnpm run lint`, a test-mode build with the focused
  integration tests, all five live states through the schema, and the affected pages in a browser
  against the dev server in dark, light and phone-width views.
- trade-executor: the focused settlement test, shown failing before the fix.

## Review

Codex CLI with `gpt-6.3-astra` reviewed this plan on 2026-12-30: approve with changes. Applied: the
narrow address type, bridge trade labels, hash typing and missing-hash handling, chain names, the
Hyperliquid button, and the corrected reasoning about saved hashes. Not applied: the snapshot page
guard (listed above), hiding slippage for bridge trades (vault trades show it too), and extra
settlement-retry tests for code this change does not touch.
