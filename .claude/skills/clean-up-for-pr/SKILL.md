---
name: clean-up-for-pr
description: Clean up a completed feature, bug fix or documentation change before PR handoff. Simplify the patch, correct code and user-facing copy, update agent and repository documentation, check CLAUDE.md conformance for TypeScript and Svelte, verify UI changes in the browser, and obtain an independent cross-agent review.
---

# Clean up for PR

Use this after implementation and focused checks, before reporting the work as
ready for review. It applies to TypeScript and Svelte code, tests, scripts,
documentation, skills and user-facing copy. Run it once for the completed
change, rather than after every nested skill or individual file edit.
When reached from a skill invoked by another skill, leave cleanup to the
outermost task after all its implementation is complete. A child skill returns
its result to its caller without starting a separate cleanup or review.

Keep the user's intended behaviour and scope. Inspect nearby code where it
helps simplify or verify the change; avoid an unrelated repository-wide
refactor. Preserve other work already present in the worktree. Follow the
user's existing authorisation for commits, pushes, PRs and production actions.
When cleanup uncovers work outside the scope, report it; if the user wants it
tracked, use [create-issue](../create-issue/SKILL.md) instead of widening the
patch.

## Establish the review scope

Read [CLAUDE.md](../../../CLAUDE.md) (`AGENTS.md` is a symlink to it). In a git
worktree, also check [worktree.md](../../docs/worktree.md). Confirm the
repository, branch and worktree, then inspect tracked, staged and untracked
changes:

```shell
pwd
git status --short --branch
git diff --stat
git diff --cached --stat
git diff --name-only
git diff --cached --name-only
git ls-files --others --exclude-standard
```

Include committed feature changes against the intended PR base when applicable
(`git diff --stat master...HEAD`). Read new untracked source files explicitly:
they are absent from `git diff`. Inspect targeted hunks and the surrounding
implementation rather than dumping the entire patch into context.

## Clean up the implementation and text

1. **Simplify the code and relevant surrounding code.** Remove unnecessary
   abstractions, redundant state, duplicated work and speculative generality.
   Prefer existing components and helpers under `$lib` and direct control flow
   when they express the same behaviour more clearly; see
   [architecture.md](../../../docs/architecture.md) for where shared code
   lives. In Svelte components, derive values with `$derived` instead of
   copying them into `$state` through an `$effect`. Keep safeguards and
   meaningful regression coverage.
2. **Correct misleading information.** Check comments, JSDoc, error messages,
   examples, test names and documentation against the actual behaviour. Date
   measurements and observations that will age (`YYYY-MM-DD`), and distinguish
   a historical snapshot from current state. Correct factual errors without
   inventing missing information.
3. **Update documentation.** Revise relevant
   [.claude/docs](../../docs/) guidance when the work changes an agent workflow
   or reveals a reusable operational lesson. Update the matching page under
   [docs/](../../../docs/) when its contracts or usage change:

   | Changed area                                        | Document                                                                                                                                                                                           |
   | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Directory structure, data fetching, shared patterns | [architecture.md](../../../docs/architecture.md)                                                                                                                                                   |
   | Colours, typography, spacing, breakpoints, logos    | [theme.md](../../../docs/theme.md)                                                                                                                                                                 |
   | Chart routes, chart data and navigation             | [chart-pages.md](../../../docs/chart-pages.md), [echarts.md](../../../docs/echarts.md)                                                                                                             |
   | Vault datasets, listings and search                 | [vault-data-source.md](../../../docs/vault-data-source.md), [vault-listings.md](../../../docs/vault-listings.md), [search.md](../../../docs/search.md)                                             |
   | `Cache-Control`, CDN caching and page speed         | [cache-invalidation.md](../../../docs/cache-invalidation.md), [cache-freshness-diagnostics.md](../../../docs/cache-freshness-diagnostics.md), [speed.md](../../../docs/speed.md)                   |
   | Page titles, descriptions, sitemaps, robots rules   | [google-webmasters.md](../../../docs/google-webmasters.md)                                                                                                                                         |
   | Keyword and SERP research scripts                   | [dataforseo.md](../../../docs/dataforseo.md)                                                                                                                                                       |
   | CSP, geographic blocking, authentication, CAPTCHA   | [security.md](../../../docs/security.md)                                                                                                                                                           |
   | Docker deployment and monitoring                    | [docker.md](../../../docs/docker.md), [monitoring.md](../../../docs/monitoring.md)                                                                                                                 |
   | New chains and chain maintenance mode               | [new-vault-chain.md](../../../docs/new-vault-chain.md), [maintenance-mode.md](../../../docs/maintenance-mode.md)                                                                                   |
   | Strategies, exchange accounts, Lagoon deposits      | [exchange-account-strategies.md](../../../docs/exchange-account-strategies.md), [lagoon-deposits.md](../../../docs/lagoon-deposits.md), [hyperliquid-vault.md](../../../docs/hyperliquid-vault.md) |
   | Test suites, frameworks, test ownership             | [tests.md](../../../docs/tests.md)                                                                                                                                                                 |
   | Libraries, backend integrations, build tools        | [dependencies.md](../../../docs/dependencies.md)                                                                                                                                                   |

   List a new document under "Additional documentation" in `CLAUDE.md`. When
   the PR is opened as a feature, add one dated line to `CHANGELOG.md`. Read
   the source files and check links and references.

4. **Check repository conformance.** Audit touched code and tests against
   `CLAUDE.md`, especially:
   - Svelte 5 runes, with legacy Svelte 4 syntax updated in modified
     components;
   - strict TypeScript, without an unexplained `any`, cast or
     `@ts-expect-error`;
   - Zod schemas for data that crosses a network or file boundary, under
     `src/lib/schemas/`, `trade-executor/schemas/` or in the feature's own
     `schemas.ts` (for example `src/lib/top-vaults/schemas.ts`);
   - `TS_PUBLIC_` and `TS_PRIVATE_` environment variable prefixes, with
     private values kept out of client code;
   - semantic theme tokens instead of literal colours, sizes and breakpoints
     ([theme.md](../../../docs/theme.md));
   - test placement in [tests.md](../../../docs/tests.md): unit tests for
     components and utilities, integration tests for `+page` components, one
     owner per shared behaviour, and `waitForHydration` before typing or
     clicking straight after `goto`.
5. **Review inline documentation for rationale and mechanism.** Components
   need the `@component` comment with usage notes and an `@example`; pages
   need the summary HTML comment; functions need multiline JSDoc with `@param`
   tags when warranted. Keep a concise summary, then explain why the code
   exists, how it achieves its purpose, and any meaningful constraints or
   failure behaviour. Replace prose that merely translates the implementation
   into English. Avoid padding simple functions or props.
6. **Check user-facing text.** For added or changed UI copy, tooltips, error
   messages, page titles and meta descriptions: use UK English and capitalise
   only the first letter of headings; check the audience, plain language and
   factual accuracy; remove jargon, filler, hype and repetition. Titles and
   descriptions of indexable pages must satisfy the search-snippet contract in
   [tests.md](../../../docs/tests.md#search-snippet-coverage). Record
   completion, or N/A when there are no user-facing text changes.
7. **Verify UI changes in the browser.** For changed components, styles or
   pages, follow "Browser automation" in `CLAUDE.md`: open the affected routes
   with Playwright against the `pnpm run dev` server, never `pnpm run preview`.
   Check dark mode only, as light mode is not supported today. Include a
   phone-width viewport, and check that tooltips remain readable and are not
   too wide. Record completion, or N/A when nothing rendered changes.
8. **Obtain an independent review** using the opposite agent as described below.

## Review with the opposite agent

Before invoking any external agent CLI, read
[agent tips and tricks](../../docs/agent-tips-and-tricks.md) and then
[agent tricks and troubleshooting](../../docs/agent-tricks-and-troubleshooting.md)
in the current session and follow their invocation, permissions, streaming,
timeout and completion rules. Those documents own the CLI recipes.

| Implementing agent | Required reviewer | Requested model                                                                    |
| ------------------ | ----------------- | ---------------------------------------------------------------------------------- |
| Codex              | Claude CLI        | Opus 5.5 (`--model claude-opus-5-5`)                                               |
| Claude             | Codex CLI         | GPT 6.2 sol (`-m gpt-6.2-sol`); `-m gpt-6-sol` when the account cannot run 6.2 sol |

Any other implementing agent, such as Grok, uses the Codex row: Claude CLI with
Opus 5.5.

Resolve and smoke-test the exact requested model before a substantial review.
Use the listed fallback only after the smoke test fails with a model
availability error, and name the model that actually ran in the report. Do not
silently substitute a moving alias or another model. If no listed CLI/model
can run after checking its setup, report the review as incomplete with the
concrete reason; finish the independent cleanup that remains possible.

Give the reviewer the task intent and reviewed file groups, including new
untracked files and relevant surrounding code. Require it to verify the worktree
and non-empty patch, read `CLAUDE.md`, and inspect the files itself. Ask for
findings ranked by severity with file:line references and residual risks,
covering correctness, regressions, missing tests, misleading text and repository
instruction compliance. Request concrete simplifications only when they remove
demonstrated unnecessary complexity without changing the intended behaviour.

The reviewer must not edit files, run tests, builds or a dev server, change
GitHub or production state, invoke this cleanup skill, or start another
reviewer. Only the implementing agent runs the cleanup workflow; this prevents
recursive review chains.

Verify each finding against the actual code and sources before applying it.
Fix substantiated issues within scope and re-run affected checks. Request a
focused follow-up if a fix changes behaviour or leaves a material concern
unresolved. Accept only a completed review with a final verdict, never a
partial event stream or an empty output file.

## Finish the handoff

Format the reviewed paths, including reviewed new files, with
`pnpm exec prettier --write path/to/Changed.svelte path/to/new.ts`, then run:

```shell
pnpm run check   # svelte-check type checking
pnpm run lint    # Prettier check and ESLint
git diff --check
```

A failure in a file the change does not touch is not part of the cleanup:
confirm it is unrelated and report it instead of fixing it here. `CLAUDE.md`
asks for formatted code before a commit or PR. Formatting the reviewed paths as
above meets that, and `pnpm run lint` checks the rest of the repository. When
that check names files outside the change, report them and leave them as they
are: `pnpm run format` would rewrite work that is not part of this change.

Run the focused tests for the change as described in
[tests.md](../../../docs/tests.md): `pnpm run test:unit --run path/to/file.test.ts`
for components and utilities, and `pnpm run build --mode=test` followed by
`pnpm run test:integration -- <match>` for touched pages. Inspect the final
status and patch, including staged and untracked files. Do not run the whole
integration suite or the e2e suite as a cleanup check.

Report the cleanup made, checks run, user-facing text and browser verification
status, reviewer and model used, review outcome, and any remaining limitations.
When a PR was requested, keep the format in "Pull requests" in `CLAUDE.md`:
Why, Lessons learnt and Summary sections, a `feat:` title prefix with its
`CHANGELOG.md` line for features, and no push or PR update without being asked.
Do not claim PR readiness when a required review or check remains incomplete.
