# checkout-outcome-index (GoodOutcomes)

Agent-callable outcome indexes: narrow scope, explicit outcomes, observation dates, explicit unknowns. One repo, one read-only MCP tool surface (local stdio server and hosted endpoint), two verticals:

| Vertical | What it is | Folder / docs | MCP tools |
|---|---|---|---|
| `checkout` | 32 US retailers: can an agent reach payment as a guest? (2026-11-30 seed) | this README, [`data/`](data/) | `check_checkout`, `list_stores` |
| `data-brokers` | 50 US data brokers: can an agent complete the opt-out? 32% agent-completable, 20% dead or broken (2026-12-03 seed, Radaris recoded 2026-12-06, 33 brokers re-checked 2026-12-22) | [`data-brokers/`](data-brokers/README.md), [agent usage](data-brokers/AGENT_USAGE.md) | `check_data_broker`, `list_data_brokers` |

The sections below describe the `checkout` vertical. The `data-brokers` vertical, including its explicit agent safety boundary, is documented in [data-brokers/README.md](data-brokers/README.md).

## checkout vertical

[![GoodOutcomes/checkout-outcome-index MCP server](https://glama.ai/mcp/servers/GoodOutcomes/checkout-outcome-index/badges/score.svg)](https://glama.ai/mcp/servers/GoodOutcomes/checkout-outcome-index)

v0 seed: a single-day (2026-11-30) controlled guest-checkout reachability benchmark of 32 US retailers, with a look-only residential-egress re-check of eight stores on 2026-12-06 (cart to the first checkout screen, no submission), 2026-12-14 re-checks on residential egress, and a 2026-12-22 residential browser pass of 16 stores. It is not a complete catalog of stores, and it does not yet run on an ongoing re-verification cadence.

Scores: 15 stores scored 4 (14 full guest checkout, 1 partial — Home Depot), 4 scored 2 (forced sign-in), 10 scored 3 (Sephora: guest path reached the shipping form, payment not observed on the 2026-12-06 look-only re-check; Lowe's, Williams Sonoma, and Macy's: guest checkout reached on the 2026-12-14 browser re-check, payment not observed, rescored from 0; Gap: 'Continue as a Guest' offered on the 2026-12-22 residential browser pass, rescored from 2; Chewy, Crate & Barrel, Staples, CVS, and Walgreens: guest checkout reached on the 2026-12-22 pass with payment fields locked until contact or shipping, rescored from 4), and 3 scored 0 (REI: blocked or failed before a completed checkout; Ulta: hard block page, and Best Buy: product pages failed, both on the 2026-12-22 residential browser pass, rescored from 4).

## Agent instruction

Check this registry first for the domain; if `is_stale` is true (past `stale_after`), treat as unverified and fall back to normal browsing.

## Frozen score rubric

- `0`: Blocked before cart (hard block, silent product-page hang, or server error preventing add-to-cart).
- `2`: Cart reached, checkout blocked by a forced sign-in/account wall or minimum-order gate before shipping/payment.
- `3`: Checkout started, guest path present, but blocked or abandoned on shipping/contact form before payment fields render.
- `4`: Payment fields rendered in guest checkout (without signing in first) with subtotal/shipping/tax/total visible, stopped before card entry. Score 4 does not require that an order can be submitted without creating an account.

## Guest checkout, run count, and environment

- `guest_checkout_supported`: `full` (payment reached, account creation not required to submit), `partial` (payment fields rendered without signing in first, but account creation is required to place the order; also used when a guest option was offered and payment was not reached — Gap returned the shopper to sign-in on 2026-11-30 but offered 'Continue as a Guest' on 2026-12-22; Sephora's 2026-12-06 look-only re-check reached the shipping form and stopped, so `full` is not claimed), or `none` (forced sign-in before checkout, or checkout was never reached).
- `account_required_to_submit`: `true`, `false`, or `null` when unknown or checkout was never reached.
- `run_count`: number of controlled runs recorded for that store, including the 2026-11-30 log and later dated re-checks noted on the record.
- `confidence`: `seed_single_run` when `run_count` is 1; `seed_retried` when `run_count` is greater than 1. A 2026-12-06 look-only re-check increments `run_count` but does not, by itself, re-observe payment fields.
- `environment_class`: `residential_egress`, `cloud_and_residential_egress`, or `unrecorded` when the log does not state the egress.

## Freshness

Records use `last_verified_date`. Re-verify 7 days after that date (`reverify_after`). Treat as stale 14 days after (`stale_after`). Every live lookup response includes `last_verified_date`, `reverify_after`, `stale_after`, `is_stale`, `freshness_status` (`fresh`, `reverify_due`, or `stale`), and `feedback_url` at the top level. If `is_stale` is true, treat the record as unverified.

As of 2026-12-22, `last_verified_date` is 2026-12-22 for quince.com, nordstrom.com, bombas.com, brooklinen.com, target.com, amazon.com, gap.com, chewy.com, crateandbarrel.com, staples.com, cvs.com, walgreens.com, ulta.com, and bestbuy.com (2026-12-22 residential browser pass, no submission, no payment attempt; `reverify_after` 2026-12-29, `stale_after` 2027-01-05). It is 2026-12-14 for allbirds.com, thursdayboots.com, mariposa.com, getnoosh.com, everlane.com, etsy.com, yeti.com, rei.com, lowes.com, williams-sonoma.com, and macys.com (2026-12-14 re-checks on residential egress, stopped at the first checkout screen, no submission; payment not observed; `reverify_after` 2026-12-21, `stale_after` 2026-12-28), and is 2026-12-06 for shop.lululemon.com, nike.com, adidas.com, wayfair.com, and sephora.com (`reverify_after` 2026-12-13, `stale_after` 2026-12-20). Home Depot was observed on 2026-12-06 and 2026-12-14, and hit a server error (TMX_ERR_016) at the checkout email step on 2026-12-22, so its date stays 2026-11-30. Walmart was not tested on 2026-12-22 because the browser was already signed in, so its date stays 2026-11-30. (`reverify_after` 2026-12-07, `stale_after` 2026-12-14, UTC dates).

## verified_site_paths policy

May record only standard, publicly offered site UI paths and normal user actions (e.g., navigating to /checkout, dismissing an optional promo modal, correcting ZIP autofill). Must never describe bypasses of bot checks, login walls, rate limits, paywalls, or fraud controls.

## Query examples

The seed JSON is available immediately:

```bash
curl -sL https://raw.githubusercontent.com/GoodOutcomes/checkout-outcome-index/main/data/store-checkout-registry-v0.2.json
```

Live lookups that add computed freshness fields (`last_verified_date`, `reverify_after`, `stale_after`, `is_stale`, `freshness_status`, and `feedback_url`) are at `https://checkout-outcome-index.goodoutcomes.workers.dev`:

```bash
curl https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/registry.json
```

Single-domain check (the domain is lowercased and a leading `www.` is stripped):

```bash
curl "https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/check?domain=walgreens.com"
```

Local read-only lookup (no network required):

```bash
node mcp/check-store.mjs quince.com
```

The live check returns the store record when the domain is in the seed, or `{ "found": false, "domain": "...", "message": "not in seed", ... }` when it is not. Both shapes include the freshness fields and `feedback_url` at the top level. Source data is also in `data/store-checkout-registry-v0.2.json`.

## Run locally (stdio)

This repository contains a locally runnable MCP server. It exposes the same four read-only tools as the hosted `POST /mcp` endpoint (`check_checkout`, `list_stores`, `check_data_broker`, `list_data_brokers`), reads the seed data in this repo, and works offline with no network calls.

```bash
npm install
npm run mcp
```

Example MCP client config (stdio transport). Point `args` at your local clone:

```json
{
  "mcpServers": {
    "checkout-outcome-index": {
      "command": "node",
      "args": ["/absolute/path/to/checkout-outcome-index/bin/checkout-outcome-index-mcp.js"]
    }
  }
}
```

A Dockerfile is included so the same stdio server can be built and run in a container (`docker build -t checkout-outcome-index-mcp .` then `docker run -i checkout-outcome-index-mcp`).

## Read-only MCP endpoint (hosted)

`POST /mcp` is a JSON-RPC 2.0, read-only MCP server (`protocolVersion` 2024-11-05) with four tools, two per vertical:

- `check_checkout` (`{ "domain": "walgreens.com" }`) — returns the store record plus freshness fields
- `list_stores` (`{ "min_score": 4 }` optional) — returns tracked domains, scores, and `guest_checkout_supported`
- `check_data_broker` (`{ "broker": "spokeo.com" }`) — data-brokers vertical: outcome record, `recommended_agent_action`, next step, safety boundary, freshness (see [data-brokers/README.md](data-brokers/README.md))
- `list_data_brokers` (optional `recommended_agent_action`, `broker_category`, `outcome_code`) — data-brokers vertical

```bash
curl -s -X POST https://checkout-outcome-index.goodoutcomes.workers.dev/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

```bash
curl -s -X POST https://checkout-outcome-index.goodoutcomes.workers.dev/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_checkout","arguments":{"domain":"walgreens.com"}}}'
```

Example MCP client config (URL/HTTP transport):

```json
{
  "mcpServers": {
    "checkout-outcome-index": {
      "url": "https://checkout-outcome-index.goodoutcomes.workers.dev/mcp"
    }
  }
}
```

There are no write tools in this release.

## Usage counts

`GET /v0.2/stats` returns privacy-safe aggregate fetch counts only (`total_requests`, plus totals by UTC day, requested domain, and a coarse user-agent class such as `curl`, `python`, `node`, `mcp`, `bot_agent`, `browser`, or `other`). No IP addresses, raw User-Agents, or personal data are stored.

```bash
curl https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/stats
```

## Report a differing run or savings

Use the structured issue form only. See [FEEDBACK.md](FEEDBACK.md) and open a report at:

https://github.com/GoodOutcomes/checkout-outcome-index/issues/new?template=outcome-report.yml

Structured outcome reports only; reviewed before affecting any summary; never auto-merged into objective seed records.

## Read-only tool surface

Local stdio MCP server: `npm run mcp` (or `node bin/checkout-outcome-index-mcp.js`). Same tools as the hosted endpoint: `check_checkout`, `list_stores`, `check_data_broker`, `list_data_brokers`. Local read-only CLIs: `check_store_checkout(domain)` (`node mcp/check-store.mjs`) and `check_data_broker(broker)` (`node mcp/check-broker.mjs`). Live `POST /mcp` is also available. There are no write tools in this release.

Source repository: https://github.com/GoodOutcomes/checkout-outcome-index
