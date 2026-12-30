# Stop embedding the strategy state file in HTML

## Problem

On 2026-12-30 the `hyper-ai` performance page was 64 MB of HTML, 4.9 MB transferred. 63.9 MB of it was
the executor's `/state` response. The executor already serves that file as Brotli (3.2 MB), so the page
carries a second, unpacked copy.

| Page                                  | HTML, uncompressed | of which `/state` |
| ------------------------------------- | -----------------: | ----------------: |
| `hyper-ai/performance`                |            64.2 MB |           63.9 MB |
| `hyper-ai/closed-positions`           |            64.8 MB |           63.9 MB |
| `master-vault/open-positions` (local) |            37.6 MB |                 – |
| `lix/performance`                     |             4.1 MB |            3.8 MB |
| `lix/fees`, `lix/tech-details/status` |             4.0 MB |            3.8 MB |

A scan of 36 live pages found no other embedded response above 0.6 MB.

## Cause

The strategy `+layout.ts` is a universal `load` that reads `/state` with SvelteKit's `fetch` for every
strategy page. During server rendering, SvelteKit records each response body read that way
(`create_universal_fetch` in `runtime/server/page/load_data.js`) and writes it into the HTML as
`<script data-sveltekit-fetched>`, so hydration does not request it again. There is no option to leave a
response out.

Pages that await the state always carry it. Pages that do not (`fees`, `source`, `tech-details/status`)
carry it when the download finishes before the page is rendered, so their size varies between requests.

## Earlier work

#1172 moved vault data from the HTML to a Brotli endpoint. #1170, #1171, #1360 and #1416 return only the
fields a page renders. None of them covered the strategy state.

## Change

1. In `+layout.ts`, read `/state` with `globalThis.fetch` on the server and with SvelteKit's `fetch` in the
   browser. SvelteKit does not record the global `fetch`. During hydration its `fetch` finds no embedded
   copy and requests the URL, as it already does on the overview page.
2. Keep the `/metadata` request as it is: it is small and hydration needs it at once.
3. Add `tests/integration/strategies/state-payload.test.ts`: the performance, position list, position and
   trade pages are still server-rendered and embed `/metadata` but not `/state`; the browser requests the
   state once; a slow download, one failed download and a changed state are handled.
4. Describe the mechanism in `docs/speed.md`.

## Consequences

- **Hydration of the performance, position and trade pages waits for a separate download.** The rendered
  page is readable while the state loads. Before, the browser had to receive the same data inside the HTML.
- **A failed browser download would replace the rendered page with a 503.** The loaders call `error(503)`
  without a state, which used to affect client-side navigation only. The browser therefore retries once
  after a network failure, a 5xx answer or a body that is not valid JSON, but not after a 4xx answer
  or a state that fails validation. A lasting failure still ends in a 503.
- **The browser can read a newer state than the server did.** Values and rows update on hydration, and a
  position that has just closed redirects to its new address.
- **The browser could reuse an old cached state**, which the embedded copy ruled out. It now revalidates
  the file on every request; an unchanged file is answered with an empty 304.
- **`DIAGNOSE=1` no longer logs the server's `/state` request**, because the global `fetch` bypasses
  `handleFetch`. `docs/docker.md` says so.

## Out of scope

- **Sending each page only its own part of the state.** The performance page needs about 31 KB. This would
  remove the 3.2 MB download and the parsing of 58 MB in the browser. It needs a server-side state cache,
  since parsing the file on every client-side navigation would block the server, and the menu counts need
  their own source. It is a separate change.
- `position-vault-data` (0.6 MB on `hyper-ai/closed-positions`) and `/metadata` (86 KB).

## Checks

- The new browser tests fail on `master` and pass with the change; all strategy integration tests; unit tests;
  `pnpm run check`; `pnpm run lint`.
- HTML size before and after with live executors, and repeated hydration of a production build.
- After the release, in a fresh browser: `/state` of the live executors answers 200 with
  `Content-Encoding: br`, and the pages hydrate. The mock API serves plain JSON, so the tests cannot show
  this.

## Review

Codex CLI with `gpt-6.3-astra` reviewed this plan on 2026-12-30: approve with changes. It confirmed the
cause and the place of the fix. Applied: the browser retry, the extra browser tests, the Brotli check after
release and the documentation of the `DIAGNOSE` exception. It agreed that per-page data and a server-side
state cache belong in a separate change.

`gpt-6.2-sol` reviewed the code the same day. Applied: stricter retry and download tests, a page without a
live RPC call in the HTML test, and exact retry wording. It also warned about a redirect loop when the
server and the browser disagree on whether a position is open. The server reads the live file, but its
follow-up showed that a browser could reuse a cached `/state`, because the executor sends `Last-Modified`
and no cache policy. The state is therefore requested with `cache: 'no-cache'`.
