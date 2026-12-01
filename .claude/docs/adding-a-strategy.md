# Adding a trade-executor strategy to the website

How to publish a newly deployed trade-executor strategy on tradingstrategy.ai.
The website lists a strategy only when the production `TS_PUBLIC_STRATEGIES`
configuration names it. Its executor's `/metadata` then decides how it is shown.

Worked example: `defi-ecosystem-vault`, added on 1 December 2026 with the same
tags as `lix`.

## Before you start

The executor must already be running and reachable at its public hostname, for
example `https://defi-ecosystem-vault.tradingstrategy.ai`. The executor service,
its Caddy route and the Cloudflare DNS record are managed in the
[strategies repository](https://github.com/tradingstrategy-ai/strategies): see
its `AGENTS.md`. Check before changing the frontend:

```shell
curl -sS https://<id>.tradingstrategy.ai/metadata | jq -c '{name, tags}'
curl -sS https://<id>.tradingstrategy.ai/status | jq -c '{executor_running, exception: .exception.exception_message}'
```

## Strategy tags

Tags come from the `tags` set in the executor's strategy module and reach the
frontend through `/metadata`. Changing them means editing the module in the
strategies repository and restarting the executor; nothing in this repository
changes.

| Tag                         | Effect on the website                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `live`                      | Detail page is public. `src/lib/strategies/page-cache.server.ts` and the strategies page filter on it.                          |
| `archived`                  | Kept off the front page (`src/routes/+page.server.ts`) and the public strategy listing. The detail page stays reachable by URL. |
| `beta`                      | Shows the Beta badge.                                                                                                           |
| `exchange_account_strategy` | Enables exchange account views: see [exchange account strategies](../../docs/exchange-account-strategies.md).                   |

Lighter Lagoon vaults (`lighter-ai`, `lix`, `defi-ecosystem-vault`) use
`beta`, `live`, `exchange_account_strategy` and `archived`.

`overrideArchivedStatus()` in `src/lib/trade-executor/client/strategy-info.ts`
adds `archived` to every executor not in `activeExecutors`. A strategy that
should appear in listings needs its id in `activeExecutors` (a code release) as
well as tags without `archived`.

## Add the configuration on harris2

Production configuration is in `~/frontend` on harris2, which is a deployment
folder, not a Git checkout. Connection details, secret handling and commands to
avoid are in the strategies repository's
[frontend service guide](https://github.com/tradingstrategy-ai/strategies/blob/master/docs/services/frontend.md).
SSH needs a YubiKey, so open one master connection and reuse it:

```shell
SSH_ASKPASS_REQUIRE=force ssh -f -N -M -o ControlPersist=3h -o ControlPath=~/.ssh/cm-harris2 harris2-tailscale
ssh -o ControlPath=~/.ssh/cm-harris2 -o ControlMaster=no -T harris2-tailscale 'cd ~/frontend && jq . strategies.json'
```

`config.env` exports `strategies.json` as `TS_PUBLIC_STRATEGIES`. Each entry is
validated by `strategyConfigurationSchema` in
`src/lib/trade-executor/schemas/configuration.ts`; an invalid entry is dropped
with a console warning.

| Field                       | Use                                                                             |
| --------------------------- | ------------------------------------------------------------------------------- |
| `id`                        | Executor id and URL slug, `/strategies/<id>`. Must be unique.                   |
| `name`                      | Display name used before metadata loads. Match the executor's `/metadata` name. |
| `url`                       | Public executor hostname.                                                       |
| `useSharePrice`             | `true` for Lagoon vaults, so returns use the share price.                       |
| `hiddenElements.timeframes` | `true` hides chart timeframe buttons, as for the AI and Lighter vaults.         |
| `frontpage`                 | `true` lists the strategy on the front page unless it is `archived`.            |

Back up the file, append the entry with `jq`, check that ids are unique and
keep the file world-readable:

```shell
cd ~/frontend
cp -p strategies.json "strategies.json.backup-$(date -u +%Y-%m-%dT%H-%M-%SZ)-before-<id>"
jq '. + [{"id": "<id>", "name": "<metadata name>", "url": "https://<id>.tradingstrategy.ai", "useSharePrice": true, "hiddenElements": {"timeframes": true}}]' strategies.json > strategies.json.new
jq -e 'map(.id) | (length == (unique | length))' strategies.json.new
mv strategies.json.new strategies.json
chmod 644 strategies.json
```

## Restart the frontend

The value is fixed when the container is created, so `docker restart` is not
enough. Rerun `update-production.sh` with the **currently running** tag; it
loads the secrets and `config.env`, and Compose recreates the container:

```shell
cd ~/frontend
docker inspect frontend-frontend-1 --format '{{.Config.Image}}'
./update-production.sh <current-tag>
```

Never run `docker compose up` in `~/frontend` without the script: the container
would lose its secrets.

## Check the page

```shell
docker ps --filter name=frontend-frontend-1 --format '{{.Image}} {{.Status}}'
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/strategies/<id>
curl -sS -o /dev/null -w '%{http_code}\n' https://tradingstrategy.ai/strategies/<id>
```

An HTTP 200 does not prove the strategy loaded. Open the page in a browser and
check the name, tag badges, TVL and deposit panel.

## Avatar

Without `static/avatars/<id>.svg` and `.webp` the page shows a broken image in
place of the strategy icon. Adding them is a code change and needs a frontend
release: see the avatar section of [theme](../../docs/theme.md).
