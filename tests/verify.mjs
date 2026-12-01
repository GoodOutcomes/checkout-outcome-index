#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDomain, wrapRegistry } from "../lib/lookup.mjs";
import { check_store_checkout, loadRegistry } from "../mcp/check-store.mjs";
import { handleRequest } from "../worker/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const registry = loadRegistry();
const llmsText = readFileSync(join(root, "llms.txt"), "utf8");

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

function eq(a, b, msg) {
  assert(a === b, msg + " (got " + JSON.stringify(a) + ", expected " + JSON.stringify(b) + ")");
}

const quince = checkDomain(registry, "WWW.Quince.COM", "2026-11-30");
eq(quince.found, true, "quince.com found");
eq(quince.domain, "quince.com", "quince.com normalized www + case");
eq(quince.store.score, 4, "quince.com score 4");
eq(quince.is_stale, false, "quince.com is_stale false on 2026-11-30");
eq(quince.freshness_status, "fresh", "quince.com freshness_status fresh on 2026-11-30");
eq(quince.last_verified_date, "2026-11-30", "quince.com last_verified_date");
eq(quince.reverify_after, "2026-12-07", "quince.com reverify_after");
eq(quince.stale_after, "2026-12-14", "quince.com stale_after");
assert(String(quince.feedback_url).includes("outcome-report.yml"), "quince.com feedback_url");

const hd = checkDomain(registry, "homedepot.com", "2026-11-30");
eq(hd.found, true, "homedepot.com found");
eq(hd.store.guest_checkout_supported, "partial", "homedepot.com guest_checkout_supported partial");
eq(hd.store.account_required_to_submit, true, "homedepot.com account_required_to_submit true");
eq(hd.store.score, 4, "homedepot.com score 4");

const missing = checkDomain(registry, "example.com", "2026-11-30");
eq(missing.found, false, "example.com found false");
eq(missing.message, "not in seed", "example.com message");
eq(missing.domain, "example.com", "example.com domain");
assert("is_stale" in missing && "freshness_status" in missing && "feedback_url" in missing, "example.com has freshness fields");
eq(missing.last_verified_date, "2026-11-30", "example.com still surfaces seed last_verified_date");

const stale = checkDomain(registry, "quince.com", "2026-12-15");
eq(stale.is_stale, true, "quince.com is_stale true on 2026-12-15");
eq(stale.freshness_status, "stale", "quince.com freshness_status stale on 2026-12-15");
eq(stale.found, true, "stale record is still found");

const due = checkDomain(registry, "quince.com", "2026-12-07");
eq(due.is_stale, false, "reverify_due is not stale on 2026-12-07");
eq(due.freshness_status, "reverify_due", "freshness_status reverify_due on 2026-12-07");
const dueLast = checkDomain(registry, "quince.com", "2026-12-14");
eq(dueLast.freshness_status, "reverify_due", "freshness_status reverify_due on 2026-12-14");
eq(dueLast.is_stale, false, "is_stale false on 2026-12-14");

const wrapped = wrapRegistry(registry, "2026-11-30");
eq(wrapped.is_stale, false, "registry wrap is_stale false");
eq(wrapped.freshness_status, "fresh", "registry wrap freshness_status fresh");
assert(Array.isArray(wrapped.stores) && wrapped.stores.length === 20, "registry wrap keeps 20 stores");
eq(wrapped.stores[0].store_id, registry.stores[0].store_id, "store data unaltered in wrap");

const cli = spawnSync(process.execPath, [join(root, "mcp/check-store.mjs"), "quince.com", "--date", "2026-11-30"], {
  encoding: "utf8",
});
eq(cli.status, 0, "CLI exit 0");
const cliJson = JSON.parse(cli.stdout);
eq(cliJson.found, true, "CLI quince found");
eq(cliJson.store.score, 4, "CLI quince score 4");
eq(cliJson.is_stale, false, "CLI quince is_stale false");

const cliHd = spawnSync(process.execPath, [join(root, "mcp/check-store.mjs"), "homedepot.com", "--date", "2026-11-30"], {
  encoding: "utf8",
});
const hdJson = JSON.parse(cliHd.stdout);
eq(hdJson.store.guest_checkout_supported, "partial", "CLI homedepot partial");
eq(hdJson.store.account_required_to_submit, true, "CLI homedepot account_required_to_submit");

const cliMiss = spawnSync(process.execPath, [join(root, "mcp/check-store.mjs"), "example.com", "--date", "2026-11-30"], {
  encoding: "utf8",
});
const missJson = JSON.parse(cliMiss.stdout);
eq(missJson.found, false, "CLI example.com not found");
eq(missJson.message, "not in seed", "CLI not in seed");

const cliStale = spawnSync(process.execPath, [join(root, "mcp/check-store.mjs"), "quince.com", "--date", "2026-12-15"], {
  encoding: "utf8",
});
const staleJson = JSON.parse(cliStale.stdout);
eq(staleJson.is_stale, true, "CLI is_stale true on 2026-12-15");
eq(staleJson.freshness_status, "stale", "CLI freshness_status stale on 2026-12-15");

async function workerJson(path, nowDate) {
  const res = await handleRequest(new Request("https://checkout-outcome-index.goodoutcomes.workers.dev" + path), {
    registry,
    nowDate,
    llmsText,
  });
  return { status: res.status, body: JSON.parse(await res.text()) };
}

const wQ = await workerJson("/v0.2/check?domain=WWW.Quince.COM", "2026-11-30");
eq(wQ.status, 200, "worker quince status 200");
eq(wQ.body.found, true, "worker quince found");
eq(wQ.body.store.score, 4, "worker quince score 4");
eq(wQ.body.is_stale, false, "worker quince is_stale false on 2026-11-30");

const wHd = await workerJson("/v0.2/check?domain=homedepot.com", "2026-11-30");
eq(wHd.body.store.guest_checkout_supported, "partial", "worker homedepot partial");
eq(wHd.body.store.account_required_to_submit, true, "worker homedepot account_required_to_submit");

const wMiss = await workerJson("/v0.2/check?domain=example.com", "2026-11-30");
eq(wMiss.body.found, false, "worker example.com found false");
eq(wMiss.body.message, "not in seed", "worker not in seed");
assert("is_stale" in wMiss.body && "feedback_url" in wMiss.body, "worker miss has freshness + feedback_url");

const wStale = await workerJson("/v0.2/check?domain=quince.com", "2026-12-15");
eq(wStale.body.is_stale, true, "worker is_stale true on 2026-12-15");
eq(wStale.body.freshness_status, "stale", "worker freshness_status stale on 2026-12-15");

const wReg = await workerJson("/v0.2/registry.json", "2026-11-30");
eq(wReg.body.freshness_status, "fresh", "worker registry freshness_status fresh");
eq(wReg.body.is_stale, false, "worker registry is_stale false");
eq(wReg.body.stores.length, 20, "worker registry 20 stores");
assert(String(wReg.body.feedback_url).includes("outcome-report.yml"), "worker registry feedback_url");

const wLlms = await handleRequest(new Request("https://checkout-outcome-index.goodoutcomes.workers.dev/llms.txt"), {
  registry,
  nowDate: "2026-11-30",
  llmsText,
});
eq(wLlms.status, 200, "worker llms.txt 200");
const llmsBody = await wLlms.text();
assert(llmsBody.includes("check?domain="), "worker llms.txt has check endpoint");
assert(llmsBody.includes("/v0.2/registry.json"), "worker llms.txt has registry endpoint");

const fn = check_store_checkout("quince.com", { registry, nowDate: "2026-11-30" });
eq(fn.store.score, 4, "exported check_store_checkout quince score 4");

function createMockKv() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async list() {
      return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true };
    },
  };
}

function createMockCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(p) {
      pending.push(p);
    },
    async flush() {
      await Promise.all(pending.splice(0));
    },
  };
}

const kv = createMockKv();
const ctx = createMockCtx();
const env = { USAGE_COUNTS: kv };
const countReq = new Request(
  "https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/check?domain=quince.com",
  { headers: { "user-agent": "curl/8.5.0" } }
);
const wCount = await handleRequest(countReq, { registry, nowDate: "2026-11-30", llmsText, env, ctx });
eq(wCount.status, 200, "kv counter check status 200");
await ctx.flush();
eq(kv.store.get("total"), "1", "check increments total");
eq(kv.store.get("day:2026-11-30"), "1", "check increments day:2026-11-30");
eq(kv.store.get("domain:quince.com"), "1", "check increments domain:quince.com");
eq(kv.store.get("ua:curl"), "1", "check increments ua:curl");

const wStats = await handleRequest(
  new Request("https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/stats", {
    headers: { "user-agent": "curl/8.5.0" },
  }),
  { registry, nowDate: "2026-11-30", llmsText, env, ctx }
);
await ctx.flush();
eq(wStats.status, 200, "stats status 200");
const statsBody = JSON.parse(await wStats.text());
eq(statsBody.total_requests, 1, "stats total_requests is 1");
eq(statsBody.by_day["2026-11-30"], 1, "stats by_day has 2026-11-30");
eq(statsBody.by_domain["quince.com"], 1, "stats by_domain has quince.com");
eq(statsBody.by_ua_class.curl, 1, "stats by_ua_class has curl");
assert(
  String(statsBody.note).includes("no IPs, raw User-Agents, or personal data"),
  "stats includes privacy note"
);
eq(kv.store.get("total"), "1", "stats does not increment total");
eq(kv.store.size, 4, "stats does not add KV keys");

const unbound = await handleRequest(
  new Request("https://checkout-outcome-index.goodoutcomes.workers.dev/v0.2/stats"),
  { registry, nowDate: "2026-11-30", llmsText }
);
const unboundBody = JSON.parse(await unbound.text());
eq(unboundBody.total_requests, 0, "stats without USAGE_COUNTS falls back to 0");
assert(unboundBody.by_domain && Object.keys(unboundBody.by_domain).length === 0, "unbound stats by_domain empty");

if (failed) {
  console.error("\n" + failed + " check(s) failed");
  process.exit(1);
}
console.log("\nAll lookup checks passed.");
